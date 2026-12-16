import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { mkdtempSync, writeFileSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { hash } from "../digest.ts";
import { prepareJob, labels } from "./jobs.ts";
import type { Core, Terminal } from "./core.ts";
import { reconcile, start } from "./recover.ts";

function temp(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), "factory-test-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  return root;
}

function setup(t: TestContext) {
  const root = temp(t);
  const { job } = prepareJob(root, "one", true, root, root);
  const terminal: Terminal = {
    address: "t1",
    labels: labels(job),
    cwd: job.directory,
    argv: job.argv,
    state: "live",
  };
  const calls: string[] = [];
  const core: Core = {
    capabilities: () => ({ version: "fake", commands: {} }),
    launch() {
      calls.push("launch");
      return terminal.address;
    },
    find: () => [terminal],
    wait(address) {
      calls.push("wait " + address);
    },
    attach(address) {
      calls.push("attach " + address);
    },
    cancel(address) {
      calls.push("cancel " + address);
    },
  };
  const path = join(job.directory, "result.json");
  const result = {
    type: "fixture",
    executionId: job.executionId,
    inputDigest: job.inputDigest,
    payload: "ready",
  };
  return { core, job, terminal, root, calls, path, result };
}

test("lost reply is recoverable after exit, with the exact byte digest", (t) => {
  const { job, root, core, terminal, calls, path, result } = setup(t);
  assert.equal(start(core, job, true).state, "pending");
  const retry = { job: structuredClone(job) };
  const bytes = JSON.stringify(result);
  writeFileSync(path, bytes);
  assert.equal(reconcile(core, retry.job).state, "pending");
  Object.assign(terminal, {
    state: "finished",
    reason: "exited",
    exit_code: 0,
  });
  assert.deepEqual(reconcile(core, retry.job), {
    state: "completed",
    address: "t1",
    digest: hash(bytes),
  });
  writeFileSync(path, bytes + " ");
  assert.equal(reconcile(core, retry.job).state, "failed");
  assert.deepEqual(calls, ["launch"]);
});

test("dispatch error reconciles without resend", (t) => {
  const { core, job, calls } = setup(t);
  core.launch = () => {
    calls.push("launch");
    throw Error("lost response");
  };
  assert.deepEqual(start(core, job, false), {
    state: "pending",
    address: "t1",
  });
  core.find = () => {
    throw Error("offline");
  };
  assert.equal(reconcile(core, job).state, "pending");
  assert.deepEqual(calls, ["launch"]);
});

test("ambiguous, stale and remote identities never authorize a side effect", (t) => {
  const { job, core, terminal, calls } = setup(t);
  start(core, job, false);
  for (const list of [
    [],
    [terminal, terminal],
    [{ ...terminal, address: "t2" }],
    [{ ...terminal, address: "remote/t1" }],
    [{ ...terminal, labels: {} }],
    [{ ...terminal, cwd: "/" }],
    [{ ...terminal, argv: ["another program"] }],
  ]) {
    core.find = () => list;
    for (const action of ["cancel", "wait", "attach"] as const)
      assert.equal(reconcile(core, job, action).state, "needs_inspection");
  }
  assert.deepEqual(calls, ["launch"]);
});

test("blocked input, idle, wait timeout and unconfirmed cancellation stay unresolved", (t) => {
  const { core, job, terminal, calls } = setup(t);
  terminal.status = { state: "blocked" };
  assert.equal(reconcile(core, job, "wait").state, "blocked");
  reconcile(core, job, "attach");
  terminal.status = "idle";
  assert.equal(reconcile(core, job, "wait").state, "pending");
  assert.equal(reconcile(core, job, "cancel").state, "pending");
  assert.equal(reconcile(core, job, "cancel").state, "pending");
  assert.deepEqual(calls, [
    "attach t1",
    "wait t1",
    "cancel t1",
    "wait t1",
    "wait t1",
  ]);
  Object.assign(terminal, {
    state: "finished",
    reason: "signal",
    exit_code: null,
  });
  assert.equal(reconcile(core, job).state, "canceled");
});

test("exit alone, stale data, unexpected fields and symlinks cannot produce success", (t) => {
  const { core, job, terminal, path, result } = setup(t);
  Object.assign(terminal, {
    state: "finished",
    reason: "exited",
    exit_code: 0,
  });
  const check = () => assert.equal(reconcile(core, job).state, "failed");
  check();
  for (const invalid of [
    "{",
    "null",
    "x".repeat(5000),
    ...[
      { executionId: "old" },
      { inputDigest: "wrong" },
      { type: "untrusted" },
      { payload: 12 },
      { unknown: true },
    ].map((change) => JSON.stringify({ ...result, ...change })),
  ]) {
    writeFileSync(path, invalid);
    check();
  }
  writeFileSync(path, JSON.stringify(result));
  terminal.exit_code = 1;
  check();
  terminal.exit_code = 0;
  const outside = join(temp(t), "outside.json");
  writeFileSync(outside, JSON.stringify(result));
  rmSync(path);
  symlinkSync(outside, path);
  check();
});
