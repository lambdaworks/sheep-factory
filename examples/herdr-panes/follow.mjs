import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { parseArgs, styleText } from "node:util";

const { values } = parseArgs({
  options: {
    run: { type: "string" },
    step: { type: "string" },
    home: { type: "string" },
  },
});
if (!/^[a-zA-Z0-9_-]{1,64}$/.test(values.run ?? "")) {
  console.error("Use --run RUN_ID [--home STATE_DIR] in a Herdr pane.");
  process.exit(2);
}
const home = resolve(
  values.home ??
    process.env.SHEEP_FACTORY_HOME ??
    join(homedir(), ".local/state/sheep-factory/fixtures"),
);
const self = fileURLToPath(import.meta.url);
const cli = fileURLToPath(new URL("../../src/cli.ts", import.meta.url));
const finished = ["accepted", "discarded", "canceled", "failed", "reported"];
const clean = (value) => String(value ?? "").replace(/[^\P{C}\n\t]/gu, "");
const bold = (value) => styleText("bold", clean(value));
const dim = (value) => styleText("dim", clean(value));

function factory(...args) {
  return JSON.parse(
    execFileSync(process.execPath, [cli, "delivery", ...args], {
      encoding: "utf8",
      env: { ...process.env, SHEEP_FACTORY_HOME: home },
      stdio: ["ignore", "pipe", "ignore"],
    }),
  );
}
function herdr(...args) {
  const result = JSON.parse(
    execFileSync("herdr-app", args, {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    }),
  );
  if (result.error) throw Error(result.error);
  return result;
}

function openStep(executionId) {
  for (const name of readdirSync(home)) {
    if (!name.startsWith("stage-")) continue;
    const directory = join(home, name);
    try {
      const input = JSON.parse(
        readFileSync(join(directory, "input.json"), "utf8"),
      );
      if (input.executionId === executionId) return { directory, input };
    } catch {}
  }
}

function describe(stage, payload) {
  if (stage === "scope")
    return [
      payload.behavior,
      "",
      payload.reproduction,
      "",
      "Files: " + payload.files.join(", "),
    ];
  if (stage === "route")
    return [
      payload.reason,
      "",
      "Conditions met: " +
        payload.matches.map((m) => (m ? "yes" : "no")).join(", "),
    ];
  if (stage === "build")
    return [
      payload.summary,
      ...payload.edits.flatMap((edit) => [
        "",
        "== " + edit.path + " ==",
        edit.content ?? "Deleted",
      ]),
    ];
  if (stage === "check" || stage === "regression")
    return [
      stage === "regression"
        ? "New tests on the original code. A failure here reproduces the bug."
        : "All tests on the patched code.",
      "Exit " + payload.exit,
      "",
      payload.log,
    ];
  return [
    payload.summary,
    ...(payload.findings ?? []).map((f) => f.severity + ": " + f.evidence),
    ...(payload.findings?.length === 0 ? ["", "No findings."] : []),
  ];
}

async function showStep() {
  const step = openStep(values.step);
  if (!step) throw Error("The step is no longer stored.");
  const { directory, input } = step;
  const name = input.context.stageName ?? input.stage;
  console.log(bold(name) + "  " + dim("attempt " + input.attempt));
  const local = ["check", "regression"].includes(input.stage);
  console.log(
    dim(
      local
        ? "Local tests"
        : input.adapter === "demo"
          ? "Offline demo"
          : "Codex  " + (input.model ?? "") + "  " + (input.reasoning ?? ""),
    ) + "\n",
  );
  const result = join(directory, "result.json"),
    failure = join(directory, "failure.txt");
  const started = Date.now();
  while (!existsSync(result)) {
    const seconds = Math.round((Date.now() - started) / 1000);
    if (existsSync(failure)) {
      console.log(
        "\n" + styleText("red", clean(readFileSync(failure, "utf8"))),
      );
      return;
    }
    const events = seconds % 3 ? [] : factory("history", values.run);
    const at = events.findLastIndex((e) => e.executionId === values.step);
    if (events.length > at + 1 && at >= 0 && !existsSync(result)) {
      console.log("\n" + styleText("yellow", "Stopped without a result."));
      return;
    }
    process.stdout.write("\rWorking  " + seconds + "s  ");
    await delay(1000);
  }
  await delay(100);
  const { payload } = JSON.parse(readFileSync(result, "utf8"));
  process.stdout.write("\r\x1b[K");
  console.log(styleText("green", "Done") + "\n");
  for (const line of describe(input.stage, payload)) console.log(clean(line));
}

function ownPane() {
  for (const space of herdr("ls").spaces)
    for (const tab of space.tabs)
      for (const terminal of tab.terminals)
        if (terminal.terminal === process.env.HC_TERMINAL_ID)
          return terminal.pane;
  throw Error("Start this in a Herdr pane.");
}

function split(panes, executionId, label) {
  const argv = [process.execPath, self];
  argv.push("--run", values.run, "--home", home, "--step", executionId);
  while (panes.length) {
    panes.sort((a, b) => b.w * b.h - a.w * a.h);
    const target = panes[0];
    const right = target.w >= target.h;
    try {
      const { pane } = herdr(
        "do",
        "pane.split",
        JSON.stringify({
          pane: target.pane,
          direction: right ? "right" : "down",
          argv,
        }),
      );
      if (right) target.w /= 2;
      else target.h /= 2;
      panes.push({ pane, w: target.w, h: target.h });
      herdr("do", "pane.rename", JSON.stringify({ pane, name: label }));
      return;
    } catch {
      if (!herdrHas(target.pane)) panes.shift();
      else throw Error("Herdr could not open a pane for " + label + ".");
    }
  }
}
function herdrHas(pane) {
  return JSON.stringify(herdr("ls")).includes(JSON.stringify(pane));
}

async function showRun() {
  const panes = [{ pane: ownPane(), w: 1.8, h: 1 }];
  const seen = new Set();
  let last = "";
  console.log(bold("Run " + values.run) + "\n");
  for (;;) {
    let run, events;
    try {
      run = factory("show", values.run);
      events = factory("history", values.run);
    } catch {
      if (!last) console.log(dim((last = "Waiting for the run to start.")));
      await delay(1000);
      continue;
    }
    for (const event of events) {
      if (!event.executionId || seen.has(event.executionId)) continue;
      const step = openStep(event.executionId);
      if (!step) continue;
      seen.add(event.executionId);
      const name = step.input.context.stageName ?? event.stage;
      const label = seen.size + " " + clean(name);
      console.log(label + dim("  " + event.occurred.slice(11, 19) + " UTC"));
      split(panes, event.executionId, label);
    }
    const gate = run.pendingGate;
    const state =
      run.state + (gate ? " " + gate.gateId : "") + (run.reason ?? "");
    if (state !== last) {
      last = state;
      if (run.state === "await_gate")
        console.log(
          "\n" +
            styleText("yellow", "Needs your answer") +
            "\n" +
            clean(gate.prompt) +
            "\n" +
            dim(clean(gate.outputs)),
        );
      else if (run.state === "await_owner")
        console.log("\n" + styleText("yellow", "Ready for your review"));
      else if (run.state !== "running")
        console.log("\n" + bold(run.state) + "\n" + clean(run.reason));
    }
    if (finished.includes(run.state)) return;
    await delay(1000);
  }
}

try {
  await (values.step ? showStep() : showRun());
} catch (error) {
  console.error(styleText("red", clean(error.message)));
}
console.log("\n" + dim("Press Ctrl+C to close this pane."));
setInterval(() => {}, 1 << 30);
