import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync, appendFileSync } from "node:fs";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { demoTask, seed } from "../../src/delivery/demo.ts";
import { cancel, clean, create } from "../../src/delivery/engine.ts";
import { git } from "../../src/delivery/git.ts";
import { canonical } from "../../src/factory/profile.ts";
import { importFactory } from "../../src/factory/revisions.ts";
import { resolveFactory } from "../../src/factory/resolve.ts";
import {
  destinations,
  grant,
  linkDestination,
  remote,
  serve,
  type Transport,
} from "../../src/machine/remote.ts";
import {
  abandonQueuedRunner,
  cancelQueuedRunner,
  configureRunner,
  queueRunner,
  refreshRunners,
} from "../../src/machine/runner-queue.ts";
import { herdrMachines } from "../../src/machine/herdr-machines.ts";
import { mutate } from "../../src/panel/bridge.ts";
import { Store } from "../../src/storage/store.ts";
import { workspace } from "../support/checkout.ts";
import { localCore } from "../support/core.ts";
import { useCoreMachineInventory } from "../support/core-machines.ts";

function setup(t: TestContext, policy = false) {
  const { cwd, root, open } = workspace(t);
  const { core } = localCore();
  const client = join(root, "client");
  let { base } = seed(client, { factory: true });
  if (policy) {
    mkdirSync(join(client, "rules"));
    writeFileSync(
      join(client, "rules/hooks.json"),
      '{"version":1,"hooks":{"preToolUse":[{"command":"exit 0"}]}}',
    );
    appendFileSync(
      join(client, ".factory/factory.yaml"),
      "\nhooks: [{format: cursor, repository: {owner: example, name: reminders}, path: rules}]\n",
    );
    git(client, "add", ".");
    git(client, "commit", "-qm", "Mandatory hook");
    base = git(client, "rev-parse", "HEAD");
  }
  const store = open(client);
  const factory = resolveFactory(join(client, ".factory"));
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
    importFactory(runner, resolveFactory(join(checkout, ".factory")), true);
    const { identity } = grant(runner, "start");
    assert.ok(identity);
    enroll(name, runner.projectId, identity, (_, msg) =>
      serve(runner, core, msg, () => {}),
    );
    return runner;
  }
  return { core, store, request, enroll, runner, base, revision, cwd, root };
}

test("a configured Desktop Core runner can reconcile a lost start reply", (t) => {
  const { core, store, request, runner, root } = setup(t);
  const alpha = runner("alpha");
  const [enrollment] = destinations(store);
  assert.ok(enrollment);
  useCoreMachineInventory(t, root, [
    { id: "fixture-core", name: "Studio", target: "studio-admin" },
  ]);
  const [profile] = herdrMachines();
  assert.ok(profile);
  let loseStart = true;
  const send: Transport = (_, message) => {
    const reply = serve(alpha, core, message, () => {});
    if (message.action === "start" && loseStart) {
      loseStart = false;
      return null;
    }
    return reply;
  };
  configureRunner(
    store,
    core,
    {
      version: 1,
      requestId: "configure",
      projectId: store.projectId,
      command: "configureRunner",
      machine: profile.id,
      name: enrollment.name,
      bridge: enrollment.target,
      checkout: alpha.projectRoot,
      destinationProject: alpha.projectId,
      identity: enrollment.snapshot.identity,
    },
    send,
  );
  assert.equal(destinations(store)[0]?.herdrId, profile.id);
  const attempt = queueRunner(store, core, request("remote"), send);
  assert.equal(attempt.assignment?.name, "alpha");
  assert.equal(attempt.receipt, null);
  const [reconciled] = refreshRunners(store, core, send).queue;
  assert.deepEqual(reconciled?.assignment, attempt.assignment);
  assert.equal(reconciled?.receipt?.state, "running");
  assert.equal(
    alpha.db.prepare("SELECT count(*) AS n FROM deliveries").get()?.n,
    1,
  );
});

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

test("a stale base rejection is durable even when its reply is lost and the base is restored", (t) => {
  const { core, store, request, runner, base } = setup(t);
  const alpha = runner("alpha");
  const beta = runner("beta");
  let rejected = false;
  const send: Transport = (name, message) => {
    const first = message.action === "start" && !rejected;
    if (first)
      git(alpha.projectRoot, "commit", "--allow-empty", "-m", "Move the base");
    const reply = serve(
      name === "alpha" ? alpha : beta,
      core,
      message,
      () => {},
    );
    if (first) {
      assert.match(
        "noStart" in reply ? String(reply.noStart) : "",
        /Base commit/,
      );
      rejected = true;
      return null;
    }
    return reply;
  };
  const queued = queueRunner(store, core, request("stale-base"), send);
  assert.equal(queued.assignment?.name, "alpha");
  assert.equal(queued.canCancel, false);
  git(alpha.projectRoot, "checkout", "--detach", base);
  const [placed] = refreshRunners(store, core, send).queue;
  assert.equal(placed?.assignment?.name, "beta");
  assert.equal(placed?.receipt?.state, "running");
  assert.equal(alpha.db.prepare("SELECT 1 FROM deliveries").get(), undefined);
});

test("a revoked grant releases a first start but leaves a prior ambiguous start pinned", (t) => {
  const { core, store, request, runner, cwd } = setup(t);
  const alpha = runner("alpha");
  const beta = runner("beta");
  const gamma = runner("gamma");
  let lost = false;
  const send: Transport = (name, message) => {
    const destination =
      name === "alpha" ? alpha : name === "beta" ? beta : gamma;
    if (message.action !== "start" || name === "gamma")
      return serve(destination, core, message, () => {});
    if (name === "beta" && !lost) {
      const result = serve(beta, core, message, () => {});
      assert.equal("receipt" in result && result.receipt?.state, "running");
      lost = true;
      return null;
    }
    grant(destination, "off");
    return JSON.parse(
      execFileSync(
        process.execPath,
        [join(cwd, "src/cli.ts"), "remote", "serve-machine"],
        {
          cwd: destination.projectRoot,
          env: { ...process.env, SHEEP_FACTORY_HOME: destination.root },
          encoding: "utf8",
          input: JSON.stringify(message),
          timeout: 10000,
        },
      ),
    );
  };
  const first = queueRunner(
    store,
    core,
    request("first-refused", "alpha"),
    send,
  );
  assert.equal(first.assignment, null);
  assert.equal(first.canCancel, true);
  assert.equal(alpha.db.prepare("SELECT 1 FROM receipts").get(), undefined);
  const ambiguous = queueRunner(store, core, request("reply-lost"), send);
  assert.equal(ambiguous.assignment?.name, "beta");
  assert.equal(ambiguous.receipt, null);
  const stillPinned = refreshRunners(store, core, send).queue.find(
    ({ runId }) => runId === "reply-lost",
  );
  assert.equal(stillPinned?.assignment?.name, "beta");
  assert.equal(stillPinned?.canCancel, false);
  assert.equal(gamma.db.prepare("SELECT 1 FROM deliveries").get(), undefined);
});

test("a first-send refusal cannot clear the assignment after another transmission", (t) => {
  const { core, store, request, runner } = setup(t);
  const alpha = runner("alpha");
  const other = new Store(store.root, Date.now, store.projectRoot);
  t.after(() => other.close());
  const start = request("overlap");
  const accept: Transport = (_, message) =>
    serve(alpha, core, message, () => {});
  const first = queueRunner(store, core, start, (target, message) => {
    if (message.action !== "start") return accept(target, message);
    const refused = accept(target, { ...message, checkout: "/changed" });
    assert.ok(refused.refused);
    const retry = queueRunner(other, core, start, (name, duplicate) => {
      const accepted = accept(name, duplicate);
      assert.equal(accepted.receipt?.state, "running");
      return null;
    });
    assert.equal(retry.receipt, null);
    return refused;
  });
  assert.equal(first.assignment?.name, "alpha");
  assert.equal(first.canCancel, false);
  const [reconciled] = refreshRunners(store, core, accept).queue;
  assert.equal(reconciled?.receipt?.state, "running");
  assert.equal(
    alpha.db.prepare("SELECT count(*) AS count FROM deliveries").get()?.count,
    1,
  );
});

test("stopping retries leaves the uncertain runner untouched and survives a restart", (t) => {
  const { core, store, request, runner } = setup(t);
  const alpha = runner("alpha");
  const beta = runner("beta");
  let starts = 0;
  const send: Transport = (name, message) => {
    if (message.action === "start") {
      starts++;
      return null;
    }
    return serve(name === "alpha" ? alpha : beta, core, message, () => {});
  };
  const pending = queueRunner(store, core, request("lost"), send);
  assert.equal(pending.assignment?.name, "alpha");
  assert.equal(pending.canAbandon, true);
  const stop = {
    version: 1,
    projectId: store.projectId,
    requestId: "stop",
    command: "remoteAbandonQueued",
    queuedRequestId: "lost",
  };
  assert.throws(
    () => abandonQueuedRunner(store, { ...stop, projectId: "other" }),
    /Project changed/,
  );
  remote(store, core, ["remove", "alpha"]);
  const abandoned = mutate(store, core, stop);
  assert.equal(abandoned.abandoned, true);
  assert.deepEqual(abandoned.assignment, pending.assignment);
  assert.equal(abandoned.receipt, null);
  assert.equal(abandoned.canCancel, false);
  assert.deepEqual(mutate(store, core, stop), abandoned);
  const reopened = new Store(store.root, Date.now, store.projectRoot);
  t.after(() => reopened.close());
  assert.deepEqual(refreshRunners(reopened, core, send).queue, [abandoned]);
  assert.deepEqual(
    queueRunner(reopened, core, request("lost"), send),
    abandoned,
  );
  assert.equal(starts, 1);
});

test("stopping retries during transport retains any receipt that comes back", (t) => {
  const { core, store, request, runner } = setup(t);
  const alpha = runner("alpha");
  const owner = new Store(store.root, Date.now, store.projectRoot);
  t.after(() => owner.close());
  const send: Transport = (_, message) => {
    const reply = serve(alpha, core, message, () => {});
    if (message.action === "start") {
      const stopped = abandonQueuedRunner(owner, {
        ...request("stop"),
        queuedRequestId: "race",
      });
      assert.equal(stopped.receipt, null);
    }
    return reply;
  };
  const result = queueRunner(store, core, request("race"), send);
  assert.equal(result.abandoned, true);
  assert.equal(result.receipt?.state, "running");
  assert.equal(
    alpha.db.prepare("SELECT count(*) AS n FROM deliveries").get()?.n,
    1,
  );
});

test("recovery can release or cancel an unsent assignment after an enrollment disappears", (t) => {
  const { core, store, request, runner } = setup(t);
  const alpha = runner("alpha");
  create(alpha, "local-delivery");
  const alphaTransport: Transport = (_, message) =>
    serve(alpha, core, message, () => {});
  const enrollment = destinations(store)[0]!;
  for (const [runId, phase] of [
    ["move", "pending"],
    ["cancel", "pending"],
    ["old-assignment", null],
  ] as const) {
    queueRunner(store, core, request(runId), alphaTransport);
    store.db
      .prepare(
        "UPDATE runner_queue SET assignment=?,transmission=? WHERE project_id=? AND request_id=?",
      )
      .run(
        canonical({
          name: enrollment.name,
          projectId: enrollment.projectId,
          identity: enrollment.snapshot.identity,
          attemptId: runId,
        }),
        phase,
        store.projectId,
        runId,
      );
  }
  remote(store, core, ["remove", "alpha"]);
  assert.equal(
    cancelQueuedRunner(store, {
      ...request("owner-cancel"),
      queuedRequestId: "cancel",
    }).state,
    "canceled",
  );
  const beta = runner("beta");
  const { queue } = refreshRunners(store, core, (target, message) => {
    assert.equal(target, "beta");
    return serve(beta, core, message, () => {});
  });
  assert.equal(
    queue.find(({ runId }) => runId === "move")?.receipt?.state,
    "running",
  );
  const legacy = queue.find(({ runId }) => runId === "old-assignment");
  assert.equal(legacy?.assignment?.name, "alpha");
  assert.equal(legacy?.canCancel, false);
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

test("placement requires a complete report from one host and waits for compatible capacity", (t) => {
  const { core, store, request, runner } = setup(t, true);
  const a = runner("alpha"),
    b = runner("beta");
  const starts: string[] = [];
  let omit = true;
  const send: Transport = (name, message) => {
    if (message.action === "start") starts.push(name);
    const result = serve(name === "alpha" ? a : b, core, message, () => {});
    if (
      message.action === "status" &&
      "runner" in result &&
      result.runner &&
      name === "alpha"
    ) {
      result.runner.policy = omit
        ? undefined
        : ["ready", "architecture", "ready"];
    }
    return result;
  };
  create(b, "busy");
  refreshRunners(store, core, send);
  assert.throws(
    () => queueRunner(store, core, request("manual", "alpha"), send),
    /No compatible machine/,
  );
  omit = false;
  const queued = queueRunner(store, core, request("automatic"), send);
  assert.equal(queued.assignment, null);
  assert.ok("issue" in queued);
  assert.match(String(queued.issue), /capacity/);
  assert.deepEqual(starts, []);
  cancel(b, core, "busy");
  clean(b, "busy");
  const [result] = refreshRunners(store, core, send).queue;
  assert.equal(result?.assignment?.name, "beta");
  assert.deepEqual(starts, ["beta"]);
});
