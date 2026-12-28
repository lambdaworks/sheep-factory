import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { parseArgs, styleText } from "node:util";
import { herdrBinary } from "../runtime/herdr-binary.ts";

type Json = Record<string, any>;
type Area = { pane: string; w: number; h: number };

const { values } = parseArgs({
  options: {
    run: { type: "string" },
    step: { type: "string" },
    home: { type: "string" },
    project: { type: "string" },
  },
});
const runId = values.run ?? "";
if (!/^[a-zA-Z0-9_-]{1,64}$/.test(runId)) {
  console.error(
    "Use --run RUN_ID [--home STATE_DIR] [--project CHECKOUT] in a Herdr pane.",
  );
  process.exit(2);
}
const home = resolve(
  values.home ??
    process.env.SHEEP_FACTORY_HOME ??
    join(homedir(), ".local/state/sheep-factory/fixtures"),
);
const project = resolve(values.project ?? process.cwd());
const self = fileURLToPath(import.meta.url);
const cli = fileURLToPath(new URL("../cli.ts", import.meta.url));
const finished = ["accepted", "discarded", "canceled", "failed", "reported"];
const clean = (value: unknown) =>
  String(value ?? "").replace(/[^\P{C}\n\t]/gu, "");
const bold = (value: unknown) => styleText("bold", clean(value));
const dim = (value: unknown) => styleText("dim", clean(value));

function factory(...args: string[]): any {
  return JSON.parse(
    execFileSync(process.execPath, [cli, "delivery", ...args], {
      cwd: project,
      encoding: "utf8",
      env: { ...process.env, SHEEP_FACTORY_HOME: home },
      stdio: ["ignore", "pipe", "ignore"],
    }),
  );
}
function herdr(...args: string[]): Json {
  const result = JSON.parse(
    execFileSync(herdrBinary("herdr-app"), args, {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    }),
  );
  if (result.error) throw Error(result.error);
  return result;
}

function openStep(executionId: string) {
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

function describe(stage: string, payload: Json): string[] {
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
        payload.matches.map((m: unknown) => (m ? "yes" : "no")).join(", "),
    ];
  if (stage === "build")
    return [
      payload.summary,
      ...payload.edits.flatMap((edit: Json) => [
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
    ...(payload.findings ?? []).map(
      (f: Json) => f.severity + ": " + f.evidence,
    ),
    ...(payload.findings?.length === 0 ? ["", "No findings."] : []),
  ];
}

async function showStep(executionId: string) {
  const step = openStep(executionId);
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
    const events: Json[] = seconds % 3 ? [] : factory("history", runId);
    const at = events.findLastIndex((e) => e.executionId === executionId);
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
          return String(terminal.pane);
  throw Error("Start this in a Herdr pane.");
}

function herdrHas(pane: string) {
  return JSON.stringify(herdr("ls")).includes(JSON.stringify(pane));
}

function split(panes: Area[], executionId: string, label: string) {
  const argv = [process.execPath, self, "--run", runId, "--home", home];
  argv.push("--project", project, "--step", executionId);
  while (panes.length) {
    panes.sort((a, b) => b.w * b.h - a.w * a.h);
    const target = panes[0]!;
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

function worktreeNote(run: Json) {
  if (run.cleaned) return dim("Worktree removed. This tab closes shortly.");
  if (!run.work || !existsSync(run.work)) return dim("Worktree removed.");
  if (["failed", "canceled"].includes(run.state) && !run.dismissed)
    return dim(
      "Worktree kept until you dismiss the run in Work → Runs: " + run.work,
    );
  return styleText(
    "yellow",
    "Worktree kept because it has changes: " + clean(run.work),
  );
}

async function showRun() {
  const panes: Area[] = [{ pane: ownPane(), w: 1.8, h: 1 }];
  const seen = new Set<string>();
  let last = "";
  let introduced = false;
  console.log(bold("Run " + runId) + "\n");
  for (;;) {
    let run: Json, events: Json[];
    try {
      run = factory("show", runId);
      events = factory("history", runId);
    } catch {
      if (!last) console.log(dim((last = "Waiting for the run to start.")));
      await delay(1000);
      continue;
    }
    if (!introduced) {
      introduced = true;
      console.log(
        dim("Worktree " + run.work) +
          "\n" +
          dim("Look, don’t edit: changes here make the run fail its checks.") +
          "\n",
      );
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
    if (finished.includes(run.state)) {
      await delay(1000);
      console.log("\n" + worktreeNote(factory("show", runId)));
      return;
    }
    await delay(1000);
  }
}

function labelSelf() {
  const terminal = process.env.HC_TERMINAL_ID;
  if (!terminal || !/^[a-zA-Z0-9_/-]{1,128}$/.test(terminal)) return;
  try {
    execFileSync(
      herdrBinary("hc"),
      ["label", terminal, "factory.viewer=" + runId],
      { stdio: "ignore", timeout: 5000 },
    );
  } catch {}
}

labelSelf();
try {
  await (values.step ? showStep(values.step) : showRun());
} catch (error) {
  console.error(styleText("red", clean((error as Error).message)));
}
console.log("\n" + dim("Press Ctrl+C to close this pane."));
setInterval(() => {}, 1 << 30);
