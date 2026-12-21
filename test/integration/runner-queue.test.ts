import assert from "node:assert/strict";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { demoTask, seed } from "../../src/delivery/demo.ts";
import { cancel, clean, create } from "../../src/delivery/engine.ts";
import { git } from "../../src/delivery/git.ts";
import { importFactory } from "../../src/factory/revisions.ts";
import { resolveFactory } from "../../src/factory/resolve.ts";
import {
  grant,
  linkDestination,
  remote,
  serve,
  type Transport,
} from "../../src/machine/remote.ts";
import {
  cancelQueuedRunner,
  queueRunner,
  refreshRunners,
} from "../../src/machine/runner-queue.ts";
import { Store } from "../../src/storage/store.ts";
import { workspace } from "../support/checkout.ts";
import { localCore } from "../support/core.ts";

function setup(t: TestContext) {
  const { cwd, root, open } = workspace(t);
  const { core } = localCore();
  const client = join(root, "client");
  const { base } = seed(client);
  const store = open(client);
  const factory = resolveFactory(join(cwd, "examples/reminders"));
  importFactory(store, factory, true);
  const { revision } = factory;
  function request(runId: string, choice: string | null = null) {
    return {
      version: 1,
      projectId: store.projectId,
      requestId: runId,
      runId,
      command: "remoteStart",
      choice,
      expectedVersion: 0,
      base,
      revision,
      adapter: "demo",
      taskType: "Bug fix",
      task: demoTask,
    };
  }
  function enroll(
    name: string,
    projectId: string,
    identity: string,
    send: Transport,
  ) {
    remote(store, core, ["enroll", name, name, projectId, identity], send);
    linkDestination(store, name, projectId, identity);
  }
  function runner(name: string) {
    const checkout = join(root, name);
    git(client, "clone", "--quiet", "--no-local", client, checkout);
    const runner = new Store(join(root, name + "-state"), Date.now, checkout);
    t.after(() => runner.close());
    importFactory(runner, factory, true);
    const { identity } = grant(runner, "start");
    assert.ok(identity);
    enroll(name, runner.projectId, identity, (_, msg) =>
      serve(runner, core, msg, () => {}),
    );
    return runner;
  }
  return { core, store, request, enroll, runner, base, revision };
}

test("a lost capacity rejection stays pinned until reconciled, then relocates safely", (t) => {
  const { core, store, request, runner } = setup(t);
  const alpha = runner("alpha");
  const beta = runner("beta");
  const holders = { alpha, beta };
  const calls: [string, Parameters<Transport>[1]][] = [];
  const send: Transport = (name, message) => {
    const destination = holders[name as keyof typeof holders];
    const first = message.action === "start" && !calls.length;
    if (first) create(alpha, "local-delivery");
    if (message.action === "start") calls.push([name, message]);
    const result = serve(destination, core, message, () => {});
    return first ? null : result;
  };
  const cancelRequest = {
    ...request("cancel"),
    queuedRequestId: "relocate",
  };
  const pending = queueRunner(store, core, request("relocate"), send);
  assert.equal(pending.assignment?.name, "alpha");
  assert.equal(pending.receipt, null);
  assert.throws(() => cancelQueuedRunner(store, cancelRequest), /Reconcile/);
  cancel(alpha, core, "local-delivery");
  clean(alpha, "local-delivery");
  const [placed] = refreshRunners(store, core, send).queue;
  assert.equal(placed?.assignment?.name, "beta");
  assert.equal(placed?.receipt?.state, "running");
  assert.deepEqual(
    calls.map(([target]) => target),
    ["alpha", "alpha", "beta"],
  );
  assert.equal(
    calls[0]?.[1].request?.requestId,
    calls[1]?.[1].request?.requestId,
  );
  assert.notEqual(
    calls[1]?.[1].request?.requestId,
    calls[2]?.[1].request?.requestId,
  );
  assert.equal(
    alpha.db.prepare("SELECT 1 FROM deliveries WHERE run_id='relocate'").get(),
    undefined,
  );
});

test("an explicitly selected run can be canceled after a definitive no-start", (t) => {
  const { core, store, request, runner } = setup(t);
  const alpha = runner("alpha");
  const send: Transport = (_, message) => {
    if (message.action === "start") create(alpha, "local-delivery");
    return serve(alpha, core, message, () => {});
  };
  const queued = queueRunner(store, core, request("pinned", "alpha"), send);
  assert.equal(queued.assignment, null);
  assert.equal(queued.receipt, null);
  const cancelRequest = { ...request("cancel"), queuedRequestId: "pinned" };
  const canceled = cancelQueuedRunner(store, cancelRequest);
  assert.equal(canceled.state, "canceled");
  assert.deepEqual(cancelQueuedRunner(store, cancelRequest), canceled);
});

test("slow status checks leave unchecked runners for the next refresh", (t) => {
  const { core, store, enroll, base, revision } = setup(t);
  let now = 0;
  t.mock.method(performance, "now", () => now);
  const ok: Transport = (_, message) => ({
    ...message,
    machine: "runner",
    capabilities: ["status", "start"],
    runs: [],
    at: new Date().toISOString(),
    revision,
    base,
  });
  for (const name of ["alpha", "beta", "gamma"]) enroll(name, name, name, ok);
  store.db
    .prepare("UPDATE destinations SET cached=json_remove(cached,'$.checked')")
    .run();
  const slow: Transport = (name, message) => {
    if (name === "gamma") return ok(name, message);
    now += 30000;
    return null;
  };
  assert.deepEqual(refreshRunners(store, core, slow), {
    queue: [],
    offline: ["alpha"],
    unchecked: ["beta", "gamma"],
  });
  assert.deepEqual(refreshRunners(store, core, slow), {
    queue: [],
    offline: ["beta"],
    unchecked: ["gamma", "alpha"],
  });
  assert.deepEqual(refreshRunners(store, core, slow), {
    queue: [],
    offline: ["alpha"],
    unchecked: ["beta"],
  });
});

test("refresh stops submitting before the remaining time cannot cover a start", (t) => {
  const { core, store, enroll, request, base, revision } = setup(t);
  let now = 0;
  let busy = true;
  t.mock.method(performance, "now", () => now);
  const started: string[] = [];
  const send: Transport = (name, message) => {
    if (message.action === "start") {
      started.push(name);
      now += 45000;
      return null;
    }
    return {
      ...message,
      machine: "runner",
      capabilities: ["status", "start"],
      runner: { adapters: ["demo"], used: 0, limit: 1, busy },
      runs: [],
      at: new Date().toISOString(),
      revision,
      base,
    };
  };
  for (const name of ["alpha", "beta", "gamma"]) {
    enroll(name, name, name, send);
    queueRunner(store, core, request(name, name), send);
  }
  busy = false;
  const { queue, offline, unchecked } = refreshRunners(store, core, send);
  assert.equal(started.length, 2);
  assert.equal(queue.filter((item) => item.assignment).length, 2);
  assert.deepEqual(offline, []);
  assert.deepEqual(unchecked, []);
  assert.equal(now, 90000);
});
