import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from "node:fs";
import { join, resolve } from "node:path";
import { test, type TestContext } from "node:test";
import { workspace } from "../support/checkout.ts";
import { localCore } from "../support/core.ts";
import { seed } from "../../src/delivery/demo.ts";
import { create, decide, drive } from "../../src/delivery/engine.ts";
import { resolveFactory } from "../../src/factory/resolve.ts";
import { importFactory } from "../../src/factory/revisions.ts";

const script = resolve("src/panel/run-panes.ts");

function viewer(
  t: TestContext,
  cwd: string,
  env: Record<string, string>,
  ...args: string[]
) {
  const child = spawn(process.execPath, [script, ...args], {
    cwd,
    env: { ...process.env, ...env },
  });
  t.after(() => child.kill());
  return new Promise<string>((done, fail) => {
    let text = "";
    const timer = setTimeout(() => {
      child.kill();
      fail(Error("The viewer did not finish: " + text));
    }, 30000);
    const read = (chunk: Buffer) => {
      text += chunk;
      if (!text.includes("Ctrl+C")) return;
      clearTimeout(timer);
      child.kill();
      done(text);
    };
    child.stdout.on("data", read);
    child.stderr.on("data", read);
  });
}

test("the viewer opens one pane per step and shows each stored result as plain text", async (t) => {
  const { root, open } = workspace(t);
  const project = join(root, "project");
  seed(project, { factory: true });
  const store = open(project);
  importFactory(store, resolveFactory(join(project, ".factory")), true);
  const { core } = localCore();
  create(store, "watched");
  const run = drive(store, core, "watched");
  assert.equal(run.state, "await_owner");
  decide(store, "watched", run.gate!, "discard", "Viewer test");

  const bin = join(root, "bin"),
    log = join(root, "herdr.log");
  mkdirSync(bin);
  writeFileSync(
    join(bin, "herdr-app"),
    `#!${process.execPath}
const { appendFileSync, readFileSync, existsSync } = require("node:fs");
const log = ${JSON.stringify(log)};
const args = process.argv.slice(2);
const splits = existsSync(log) ? readFileSync(log, "utf8").split("\\n").filter((l) => l.includes("pane.split")).length : 0;
if (args[0] === "ls")
  console.log(JSON.stringify({ spaces: [{ tabs: [{ terminals: [{ terminal: "t9", pane: "p0" }] }] }] }));
else {
  appendFileSync(log, JSON.stringify(args) + "\\n");
  console.log(JSON.stringify({ pane: "p" + (splits + 1) }));
}
`,
  );
  chmodSync(join(bin, "herdr-app"), 0o755);
  writeFileSync(
    join(bin, "hc"),
    `#!${process.execPath}
require("node:fs").appendFileSync(${JSON.stringify(log)}, JSON.stringify(["hc", ...process.argv.slice(2)]) + "\\n");
`,
  );
  chmodSync(join(bin, "hc"), 0o755);
  const env = { PATH: bin + ":" + process.env.PATH, HC_TERMINAL_ID: "t9" };
  const home = ["--run", "watched", "--home", store.root, "--project", project];
  const overview = await viewer(t, root, env, ...home);
  assert.match(overview, /discarded/);
  assert.match(overview, /Worktree removed/);
  assert.ok(existsSync(log), overview);
  const lines = readFileSync(log, "utf8")
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line));
  assert.deepEqual(lines[0], ["hc", "label", "t9", "factory.viewer=watched"]);
  const calls = lines
    .filter(([first]) => first !== "hc")
    .map(([, command, input]) => ({ command, ...JSON.parse(input) }));
  assert.deepEqual(
    calls.filter((c) => c.command === "pane.rename").map((c) => c.name),
    ["1 scope", "2 build", "3 regression", "4 check", "5 review"],
  );
  const steps = calls.filter((c) => c.command === "pane.split");
  assert.equal(steps.length, 5);
  assert.equal(steps[0].pane, "p0");

  const args = (index: number): string[] => steps[index].argv.slice(2);
  const [build, regression] = await Promise.all([
    viewer(t, project, env, ...args(1)),
    viewer(t, project, env, ...args(2)),
  ]);
  assert.match(build!, /== reminders\.mjs ==/);
  assert.match(regression!, /Exit 1/);

  const execution = args(4).at(-1)!;
  const stage = readdirSync(store.root)
    .filter((name) => name.startsWith("stage-"))
    .map((name) => join(store.root, name))
    .find((path) =>
      readFileSync(join(path, "input.json"), "utf8").includes(execution),
    )!;
  writeFileSync(
    join(stage, "result.json"),
    JSON.stringify({
      payload: { summary: "Safe\u001b]0;title\u0007 text", findings: [] },
    }),
  );
  const review = await viewer(t, project, env, ...args(4));
  assert.match(review, /Safe\]0;title text/);
  assert.ok(!review.includes("\u0007") && !review.includes("\u001b]"));
});
