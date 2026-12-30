import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { test } from "node:test";
import { demoTask, seed } from "../../src/delivery/demo.ts";
import { git } from "../../src/delivery/git.ts";
import { worktreeName } from "../../src/delivery/intake.ts";
import { importFactory } from "../../src/factory/revisions.ts";
import { resolveFactory } from "../../src/factory/resolve.ts";
import {
  grant,
  linkDestination,
  remote,
  type Transport,
} from "../../src/machine/remote.ts";
import {
  cancelQueuedRunner,
  queueRunner,
  refreshRunners,
  runnerAction,
  runnerQueue,
} from "../../src/machine/runner-queue.ts";
import { herdrCore } from "../../src/runtime/core.ts";
import { Store } from "../../src/storage/store.ts";
import { backup, restore } from "../../src/storage/database.ts";
import { workspace } from "../support/checkout.ts";

test("places independent deliveries on two runner processes and reviews the exact remote attempt", async (t) => {
  const ws = workspace(t);
  const client = join(ws.root, "client");
  const { base } = seed(client, { factory: true });
  const factory = resolveFactory(join(client, ".factory"));
  const local = ws.open(client);
  importFactory(local, factory, true);
  const cli = join(ws.cwd, "src/cli.ts");
  const core = herdrCore();
  const targets = new Map<
    string,
    { root: string; home: string; projectId: string; identity: string }
  >();
  const calls: string[] = [];
  let drop = "";
  const send: Transport = (target, message) => {
    const runner = targets.get(target)!;
    const value = JSON.parse(
      execFileSync(process.execPath, [cli, "remote", "serve-machine"], {
        cwd: ws.root,
        env: { ...process.env, SHEEP_FACTORY_HOME: runner.home },
        encoding: "utf8",
        input: JSON.stringify(message),
        timeout: 30000,
      }),
    );
    if (message.action === "start") calls.push(target);
    if (drop === message.action) {
      drop = "";
      return null;
    }
    return value;
  };
  const runIds = [randomUUID(), randomUUID(), randomUUID()];
  t.after(() => {
    for (const runId of runIds) {
      const list = JSON.parse(
        execFileSync(
          "hc",
          ["ls", "--all", "--json", "--label", "factory.run=" + runId],
          { encoding: "utf8" },
        ),
      );
      for (const term of list.terminals) {
        const record = JSON.parse(
          execFileSync("hc", ["get", "--json", term.address], {
            encoding: "utf8",
          }),
        );
        assert.ok(record.cwd.startsWith(ws.root + "/"));
        if (record.state === "finished")
          execFileSync("hc", ["rm", "--json", term.address]);
      }
    }
  });
  for (const name of ["alpha", "beta"]) {
    const root = join(ws.root, name);
    git(client, "clone", "--quiet", "--no-local", client, root);
    const home = join(ws.root, name + "-state");
    const runner = new Store(home, Date.now, root);
    importFactory(runner, resolveFactory(join(root, ".factory")), true);
    const { identity } = grant(runner, "manage");
    assert.ok(identity);
    targets.set(name, { root, home, projectId: runner.projectId, identity });
    runner.close();
    remote(
      local,
      core,
      ["enroll", name, name, runner.projectId, identity],
      send,
    );
    linkDestination(local, name, runner.projectId, identity);
  }
  const request = (runId: string) => ({
    version: 1,
    projectId: local.projectId,
    requestId: runId,
    runId,
    command: "remoteStart",
    choice: null,
    expectedVersion: 0,
    base,
    revision: factory.revision,
    adapter: "demo",
    taskType: "Bug fix",
    task: demoTask,
  });
  drop = "start";
  const first = queueRunner(local, core, request(runIds[0]!), send);
  assert.equal(first.assignment?.name, "alpha");
  assert.equal(first.receipt, null);
  const archive = join(ws.root, "queue-backup");
  const restoredHome = join(ws.root, "restored");
  backup(local.db, local.root, archive);
  restore(archive, restoredHome);
  const restored = new Store(restoredHome, Date.now, client);
  try {
    assert.throws(
      () => queueRunner(restored, core, request(runIds[0]!), send),
      /restored queue is read-only/,
    );
  } finally {
    restored.close();
  }
  assert.equal(
    queueRunner(local, core, request(runIds[1]!), send).assignment?.name,
    "beta",
  );
  assert.equal(
    queueRunner(local, core, request(runIds[2]!), send).assignment,
    null,
  );
  refreshRunners(local, core, send);
  assert.deepEqual(calls, ["alpha", "beta", "alpha"]);
  assert.equal(
    runnerQueue(local).find((item) => item.runId === runIds[0])?.receipt?.state,
    "running",
  );
  assert.equal(
    local.db.prepare("SELECT count(*) n FROM deliveries").get()?.n,
    0,
  );
  const runner = targets.get("alpha")!;
  const action = (op: string, data: object, requestId = randomUUID()) =>
    runnerAction(
      local,
      core,
      {
        version: 1,
        projectId: local.projectId,
        requestId,
        name: "alpha",
        destinationProject: runner.projectId,
        identity: runner.identity,
        action: op,
        data: { runId: runIds[0], ...data },
      },
      send,
    );
  async function review(attempt: number) {
    const deadline = Date.now() + 30000;
    while (Date.now() < deadline) {
      const record = action("detail", {});
      if (record.state === "await_owner" && record.attempt === attempt)
        return record;
      assert.ok(record.state === "running", record.state);
      await delay(200);
    }
    throw Error("Runner did not reach the review gate");
  }
  const original = await review(1);
  assert.equal(original.regression.exit, 1);
  assert.equal(original.check.exit, 0);
  const decision = (
    record: typeof original,
    disposition: string,
    reason = "",
  ) => ({
    expectedVersion: record.version,
    ...record.gate,
    disposition,
    reason,
  });
  action("decide", decision(original, "rework", "Cover offline replay"));
  const revised = await review(2);
  assert.match(revised.diff, /offline replay/);
  assert.throws(() => action("decide", decision(original, "accept")));
  const acceptance = randomUUID();
  drop = "decide";
  assert.throws(
    () => action("decide", decision(revised, "accept"), acceptance),
    /Unknown delivery or decision/,
  );
  assert.equal(
    action("decide", decision(revised, "accept"), acceptance).state,
    "accepted",
  );
  assert.equal(git(runner.root, "rev-parse", "HEAD"), base);
  assert.equal(git(runner.root, "status", "--short"), "");
  const branch = action("detail", {}).branch;
  assert.equal(branch, "herdr/" + worktreeName(demoTask.task));
  assert.match(
    git(runner.root, "show", branch + ":retry.test.mjs"),
    /offline replay/,
  );
  assert.equal(git(client, "branch", "--list", "herdr/*"), "");
  const callsBeforeCancellation = calls.length;
  const cancelDuringRefresh: Transport = (target, message) => {
    const reply = send(target, message);
    if (target === "alpha" && message.action === "status")
      cancelQueuedRunner(local, {
        version: 1,
        projectId: local.projectId,
        requestId: randomUUID(),
        queuedRequestId: runIds[2],
      });
    return reply;
  };
  const canceled = queueRunner(
    local,
    core,
    request(runIds[2]!),
    cancelDuringRefresh,
  );
  assert.equal(canceled.receipt?.state, "canceled");
  assert.equal(calls.length, callsBeforeCancellation);
});
