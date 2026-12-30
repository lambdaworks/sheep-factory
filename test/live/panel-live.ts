import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
  mkdtempSync,
  writeFileSync,
  existsSync,
  realpathSync,
  rmSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { git } from "../../src/delivery/git.ts";
import { Store } from "../../src/storage/store.ts";
import { create } from "../../src/delivery/engine.ts";
import { register } from "../../src/delivery/coordinator.ts";
import { load } from "../../src/delivery/records.ts";
import { demoTask } from "../../src/delivery/demo.ts";
import { demoProject } from "../support/demo-project.ts";

test("panel closes mid-run, reopens, requests rework and retains only the second tree", async (t) => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "hf-panel-")));
  const project = join(root, "project"),
    other = join(root, "other");
  const env = { ...process.env, SHEEP_FACTORY_HOME: join(root, "store") };
  const cli = join(process.cwd(), "src/cli.ts");
  function call(cwd: string, ...args: string[]) {
    return JSON.parse(
      execFileSync(process.execPath, [cli, ...args], {
        cwd,
        env,
        encoding: "utf8",
        timeout: 60000,
      }),
    );
  }
  demoProject(env.SHEEP_FACTORY_HOME, project);
  demoProject(env.SHEEP_FACTORY_HOME, other);
  const snapshot = (id?: string) =>
    call(project, "panel", "snapshot", ...(id ? [id] : [])).result;
  const view = snapshot();
  const request = {
    command: "start",
    version: 1,
    requestId: "open",
    projectId: view.projectId,
    expectedVersion: 0,
    base: view.base,
    revision: view.activeRevision,
    runId: "retry",
    task: demoTask,
    taskType: "Bug fix",
    adapter: "demo",
  };
  function send(data: object, cwd = project) {
    const { path, token } = call(cwd, "panel", "prepare").result;
    writeFileSync(path, JSON.stringify(data), { flag: "wx" });
    const result = call(cwd, "panel", "send", token);
    assert.ok(!existsSync(path));
    return result;
  }
  t.after(() => {
    const rows = call(project, "delivery", "list");
    for (const row of rows) {
      const history = call(project, "delivery", "history", row.runId);
      for (const address of new Set<string>(
        history.map((e: { terminal: string }) => e.terminal).filter(Boolean),
      )) {
        const terminal = JSON.parse(
          execFileSync("hc", ["get", "--json", address], { encoding: "utf8" }),
        );
        if (
          terminal.state === "finished" &&
          terminal.cwd.startsWith(env.SHEEP_FACTORY_HOME + "/stage-")
        )
          execFileSync("hc", ["rm", "--json", address]);
      }
    }
    rmSync(root, { recursive: true, force: true });
  });
  assert.equal(send(request, other).error.code, "forbidden");
  assert.equal(send({ ...request, base: "old" }).error.code, "stale");
  const first = send(request);
  assert.ok(first.ok, JSON.stringify(first));
  assert.equal(first.result.state, "running");
  // Observe only SQLite while the panel is gone. No polling command can wake the coordinator.
  const cwd = process.cwd();
  process.chdir(project);
  const store = new Store(env.SHEEP_FACTORY_HOME);
  process.chdir(cwd);
  async function waitForGate() {
    const deadline = Date.now() + 90000;
    while (Date.now() < deadline && load(store, "retry").state === "running")
      await delay(150);
    const run = load(store, "retry");
    assert.equal(run.state, "await_owner", run.reason);
    return snapshot("retry").detail;
  }
  try {
    const original = await waitForGate();
    assert.deepEqual(send(request), first);
    const quality = () =>
      call(project, "panel", "quality", JSON.stringify({ cohort: "demo" }))
        .result.quality;
    assert.doesNotMatch(
      JSON.stringify([
        original,
        quality(),
        call(project, "quality", "show", "retry"),
      ]),
      /"recommend"|"shadow":|Points earned/,
    );
    assert.equal(
      send({ ...request, taskType: "Another" }).error.code,
      "conflict",
    );
    const decision = {
      version: 1,
      command: "decide",
      projectId: view.projectId,
      runId: "retry",
      requestId: "feedback",
      expectedVersion: original.version,
      ...original.gate,
      disposition: "rework",
      reason: "Exercise offline replay.",
      reasonKind: "defect",
    };
    const receipt = send(decision);
    assert.ok(receipt.ok, JSON.stringify(receipt));
    assert.deepEqual(send(decision), receipt);
    const next = await waitForGate();
    assert.notEqual(next.gate.candidateDigest, original.gate.candidateDigest);
    assert.equal(
      send({ ...decision, requestId: "stale", disposition: "accept" }).error
        .code,
      "stale",
    );
    const accept = {
      ...decision,
      ...next.gate,
      expectedVersion: next.version,
      requestId: "keep",
      disposition: "accept",
      reason: "",
      reasonKind: undefined,
    };
    const kept = send(accept);
    assert.equal(kept.result.state, "accepted");
    assert.deepEqual(send(accept), kept);
    const accepted = snapshot("retry").detail;
    const report = quality();
    assert.equal(report.metrics.firstPass.value, 0);
    assert.equal(report.metrics.falsePositives.value, 1);
    assert.equal(report.cases[0].taskScore.label, "needs-work");
    assert.deepEqual(
      call(project, "quality", "report", "--cohort=demo"),
      report,
    );
    assert.equal(
      call(other, "quality", "report", "--cohort=demo").cases.length,
      0,
    );
    assert.equal(
      git(project, "rev-parse", accepted.branch + "^{tree}"),
      next.candidate.tree,
    );
    assert.equal(git(project, "rev-parse", "HEAD"), view.base);
    assert.deepEqual(
      accepted.events
        .filter((e: { decision: string }) => e.decision)
        .map((e: { decision: string }) => e.decision),
      ["rework", "accept"],
    );
    assert.equal(
      accepted.events.filter(
        (e: { event: string }) => e.event === "dispatch_claimed",
      ).length,
      9,
    );
    assert.equal(call(other, "panel", "snapshot").result.runs.length, 0);
    // Simulate a lost wake after queueing. Refresh must recover exactly once.
    writeFileSync(
      join(project, "slow.test.mjs"),
      'import test from "node:test";test("slow",()=>new Promise(resolve=>setTimeout(resolve,12000)));',
    );
    git(project, "add", "slow.test.mjs");
    git(project, "commit", "-qm", "Slow check for cancellation");
    process.chdir(project);
    try {
      create(store, "stop");
      register(store, "stop");
    } finally {
      process.chdir(cwd);
    }
    snapshot("stop");
    snapshot("stop");
    const until = Date.now() + 90000;
    while (Date.now() < until) {
      const r = load(store, "stop");
      if (r.state !== "running" || (r.job?.stage === "check" && r.job.address))
        break;
      await delay(100);
    }
    const checking = load(store, "stop");
    assert.equal(checking.job?.stage, "check");
    const cancel = {
      version: 1,
      command: "cancel",
      requestId: "cancel",
      runId: "stop",
      projectId: view.projectId,
      expectedVersion: checking.version,
    };
    assert.equal(send({ ...cancel, expectedVersion: 0 }).error.code, "stale");
    const stopping = send(cancel);
    assert.equal(stopping.result.state, "canceling");
    assert.deepEqual(send(cancel), stopping);
    const timeout = Date.now() + 20000;
    while (load(store, "stop").state === "canceling" && Date.now() < timeout)
      await delay(100);
    const stopped = snapshot("stop").detail;
    assert.equal(stopped.state, "canceled");
    assert.equal(
      stopped.events.filter(
        (e: { event: string }) => e.event === "dispatch_claimed",
      ).length,
      4,
    );
    t.diagnostic(
      "Retained " + accepted.branch + " at " + accepted.candidate.tree,
    );
  } finally {
    store.close();
  }
});
