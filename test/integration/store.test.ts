import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import {
  mkdtempSync,
  readFileSync,
  writeFileSync,
  rmSync,
  readdirSync,
  existsSync,
} from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { DatabaseSync } from "node:sqlite";
import { CommandError } from "../../src/contract.ts";
import { Store } from "../../src/storage/store.ts";
import { envelope, execute } from "../../src/commands.ts";
import { backup, cleanup, restore } from "../../src/storage/database.ts";
import { hash } from "../../src/digest.ts";
import { labels, prepareJob } from "../../src/runtime/jobs.ts";
import type { Core } from "../../src/runtime/core.ts";

function directory(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), "store-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  return root;
}
function open(t: TestContext, root = directory(t), now = Date.now) {
  const s = new Store(root, now);
  t.after(() => s.close());
  return s;
}

function fixture() {
  let launches = 0,
    observations = 0,
    finished = false;
  const core: Core = {
    capabilities: () => ({ version: "test", commands: {} }),
    launch(job) {
      launches++;
      execFileSync(process.execPath, [job.argv[1]!], { cwd: job.directory });
      return "t7";
    },
    find(job) {
      observations++;
      return [
        {
          address: "t7",
          cwd: job.directory,
          argv: job.argv,
          labels: labels(job),
          state: finished ? "finished" : "live",
          exit_code: 0,
          reason: "exited",
        },
      ];
    },
    cancel() {},
    wait() {},
    attach() {},
  };
  return {
    core,
    finish: () => {
      finished = true;
    },
    counts: () => [launches, observations],
  };
}
const create = {
  command: "create",
  runId: "demo",
  requestId: "one",
  expectedVersion: 0,
} as const;

async function race(
  t: TestContext,
  root: string,
  count: number,
  clock: number,
) {
  const script = `
    import {Store} from "./src/storage/store.ts";
    const store=new Store(process.argv[1],()=>Number(process.argv[2]));
    try{
      const {lease}=store.begin({command:"create",runId:"demo",requestId:"child-"+process.pid});
      console.log(JSON.stringify({generation:lease.snapshot.generation,dispatch:lease.dispatch}));
    } catch(error){
      if(error.code!=="conflict")throw error;
      console.log("null");
    }
    process.stdin.resume();
  `;
  const workers = Array.from({ length: count }, () =>
    spawn(
      process.execPath,
      ["--input-type=module", "-e", script, root, String(clock)],
      { stdio: ["pipe", "pipe", "inherit"] },
    ),
  );
  t.after(() => workers.forEach((child) => child.stdin.end()));
  return (
    await Promise.all(
      workers.map(async (child) => {
        const output = await once(child.stdout, "data");
        return JSON.parse(output[0].toString());
      }),
    )
  ).filter(Boolean);
}

test(
  "concurrent claims dispatch once, two replacements race after expiry",
  { timeout: 15000 },
  async (t) => {
    const root = directory(t);
    assert.deepEqual(await race(t, root, 6, 1000), [
      { generation: 1, dispatch: true },
    ]);
    assert.deepEqual(await race(t, root, 2, 50000), [
      { generation: 2, dispatch: false },
    ]);
    const store = open(t, root, () => 50001);
    assert.deepEqual(
      store.history("demo").map((row) => row.type),
      ["dispatch_claimed", "observer_claimed"],
    );
    assert.equal(
      readdirSync(root).filter((f) => f.startsWith("fixture-")).length,
      1,
    );
    assert.throws(() => store.show("../unsafe"));
    assert.throws(() =>
      store.begin({ ...create, runId: "missing", command: "cancel" }),
    );
    assert.throws(() => store.rebuild(), /leases/);
  },
);

test("stale observer cannot renew, publish or repeat dispatch", (t) => {
  let now = 0;
  const store = open(t, directory(t), () => now);
  const a = store.begin({ ...create, expectedVersion: undefined });
  assert.ok("lease" in a);
  now = 20000;
  store.checkpoint(a.lease);
  now = 35000;
  assert.throws(
    () => store.begin({ ...create, expectedVersion: undefined }),
    /holds/,
  );
  now = 60000;
  const b = store.begin({ ...create, expectedVersion: undefined });
  assert.ok("lease" in b);
  assert.equal(b.lease.dispatch, false);
  assert.throws(() => store.finish(a.lease, { state: "completed" }), /expired/);
  assert.throws(() => store.checkpoint(a.lease), /expired/);
  store.finish(b.lease, {
    state: "pending",
    reason: "secret=hidden Bearer sensitive",
  });
  assert.doesNotMatch(
    JSON.stringify(store.history("demo")),
    /hidden|sensitive/,
  );
  assert.equal(store.show("demo").version, 3);
});

test("a killed transaction leaves one collectible object and preserves referenced evidence", (t) => {
  const store = open(t);
  const claim = store.begin({ ...create, expectedVersion: undefined });
  assert.ok("lease" in claim);
  const script = `
    import {Store} from "./src/storage/store.ts";
    import {putObject} from "./src/storage/artifacts.ts";
    import {hash} from "./src/digest.ts";
    const store=new Store(process.argv[1]);
    store.db.exec("BEGIN IMMEDIATE");
    putObject(store.root,Buffer.from("orphan"),"result",hash("orphan"));
    process.kill(process.pid,"SIGKILL");
  `;
  assert.throws(
    () =>
      execFileSync(process.execPath, [
        "--input-type=module",
        "-e",
        script,
        store.root,
      ]),
    (error: NodeJS.ErrnoException & { signal?: string }) =>
      error.signal === "SIGKILL",
  );
  const orphan = hash("orphan");
  assert.deepEqual(cleanup(store.db, store.root, false).orphans, [orphan]);
  assert.ok(existsSync(join(store.root, "objects", orphan)));
  assert.deepEqual(cleanup(store.db, store.root, true).orphans, [orphan]);
  assert.deepEqual(cleanup(store.db, store.root, true).orphans, []);
  assert.equal(store.show("demo").artifacts[0]?.available, true);
  assert.equal(
    store.db.prepare("SELECT digest FROM cleanup_log").get()?.digest,
    orphan,
  );
});

test("receipts, event replay and backup preserve the exact run without external effects", (t) => {
  const base = directory(t);
  const store = open(t, join(base, "live"));
  const fixtureCore = fixture();
  const { core } = fixtureCore;
  const request = { version: 1, ...create };
  const original = envelope(store, core, request);
  assert.equal(original.ok, true);
  assert.deepEqual(fixtureCore.counts(), [0, 0]);
  execute(store, core, {
    command: "reconcile",
    requestId: "wake",
    runId: "demo",
  });
  const expectedVersion = store.show("demo").version;
  fixtureCore.finish();
  const done = execute(store, core, {
    ...create,
    requestId: "two",
    command: "reconcile",
    expectedVersion,
  });
  assert.equal(done.state, "completed");
  assert.equal(done.artifacts.length, 2);
  assert.deepEqual(envelope(store, core, request), original);
  for (const [patch, code] of [
    [{ runId: "other" }, "conflict"],
    [{ requestId: "different" }, "stale"],
    [{ projectId: "elsewhere" }, "forbidden"],
    [{ admin: true }, "invalid"],
    [{ version: 2 }, "unsupported"],
  ] as const) {
    const response = envelope(store, core, { ...request, ...patch });
    assert.ok(!response.ok);
    assert.equal(response.error.code, code);
  }
  const history = store.history("demo");
  assert.deepEqual(
    history.map((e) => e.sequence),
    [1, 2, 3, 4, 5, 6],
  );
  assert.throws(() => store.db.exec("DELETE FROM events"), /immutable/);
  const destination = join(base, "backup");
  backup(store.db, store.root, destination);
  const restoredPath = join(base, "restored");
  restore(destination, restoredPath);
  const restored = open(t, restoredPath);
  assert.deepEqual(restored.history("demo"), history);
  assert.deepEqual(restored.show("demo"), done);
  restored.db.exec(
    "UPDATE runs SET state='corrupt';DELETE FROM executions; DELETE FROM artifacts",
  );
  restored.rebuild();
  assert.deepEqual(restored.show("demo"), done);
  assert.deepEqual(restored.list(), store.list());
  assert.deepEqual(restored.history("demo"), history);
  assert.deepEqual(envelope(restored, core, request), original);
  assert.deepEqual(fixtureCore.counts(), [1, 2]);
  assert.throws(() => restore(destination, restoredPath));
  const digest = done.digest!;
  writeFileSync(join(destination, "objects", digest), "changed");
  assert.throws(() => restore(destination, join(base, "corrupt")), /digest/);
  assert.ok(!existsSync(join(base, "corrupt")));
  rmSync(join(store.root, "objects", digest));
  assert.equal(store.show("demo").artifacts[1]?.available, false);
  assert.throws(() => backup(store.db, store.root, join(base, "incomplete")));
});

test("old file claims reconcile without launching and import the original identity", (t) => {
  const root = directory(t);
  const { job } = prepareJob(root, "old", true, process.cwd(), process.cwd());
  writeFileSync(join(root, hash("old") + ".json"), JSON.stringify(job));
  const store = open(t, root);
  const { core, counts } = fixture();
  const result = execute(store, core, {
    ...create,
    runId: "old",
    expectedVersion: undefined,
  });
  assert.equal(result.executionId, job.executionId);
  assert.deepEqual(counts(), [0, 1]);
  assert.equal(store.history("old")[0]?.type, "legacy_imported");
});

test("newer schemas are refused without modifying them", (t) => {
  const root = directory(t);
  const path = join(root, "factory.sqlite");
  const db = new DatabaseSync(path);
  db.exec("PRAGMA user_version=800");
  db.close();
  const bytes = readFileSync(path);
  assert.throws(() => new Store(root), /newer/);
  assert.deepEqual(readFileSync(path), bytes);
});

test("stdin returns one versioned result or a safe error", (t) => {
  const root = directory(t);
  const run = (input: string) =>
    execFileSync(process.execPath, ["src/cli.ts", "json"], {
      input,
      encoding: "utf8",
      env: { ...process.env, SHEEP_FACTORY_HOME: root },
    });
  assert.deepEqual(
    JSON.parse(run('{"version":1,"command":"list","requestId":"read"}')).result
      .runs,
    [],
  );
  assert.throws(
    () => run("password=private"),
    (error: { stdout: string }) => {
      assert.equal(JSON.parse(error.stdout).error.code, "invalid");
      assert.doesNotMatch(error.stdout, /private/);
      return true;
    },
  );
});

test("cancel before wake is durable, and receipt replay never signals twice", (t) => {
  const store = open(t);
  const { core, counts } = fixture();
  let wakes = 0;
  const request = { version: 1, ...create };
  const wake = () => {
    wakes++;
  };
  const first = envelope(store, core, request, wake);
  const cancel = {
    ...request,
    requestId: "stop",
    command: "cancel",
    expectedVersion: 1,
  };
  const stopped = envelope(store, core, cancel);
  assert.ok(stopped.ok);
  assert.deepEqual(envelope(store, core, cancel), stopped);
  assert.deepEqual(envelope(store, core, request, wake), first);
  assert.equal(wakes, 1);
  assert.equal(
    execute(store, core, {
      command: "reconcile",
      requestId: "late",
      runId: "demo",
    }).state,
    "canceled",
  );
  assert.deepEqual(counts(), [0, 0]);
});

test("restoring queued work never authorizes a second launch from the original directory", (t) => {
  const root = directory(t);
  const store = open(t, join(root, "original"));
  const { core, counts } = fixture();
  execute(store, core, create);
  backup(store.db, store.root, join(root, "backup"));
  restore(join(root, "backup"), join(root, "copy"));
  const copy = open(t, join(root, "copy"));
  const response = execute(copy, core, {
    command: "reconcile",
    requestId: "after",
    runId: "demo",
  });
  assert.equal(response.state, "needs_inspection");
  assert.deepEqual(counts(), [0, 0]);
  assert.equal(
    execute(copy, core, {
      command: "reconcile",
      requestId: "again",
      runId: "demo",
    }).state,
    "needs_inspection",
  );
  assert.deepEqual(counts(), [0, 0], "A blocked dispatch never launches");
  assert.equal(copy.validate("demo").valid, true);
  const digest = response.artifacts[0]!.digest;
  rmSync(join(copy.root, "objects", digest));
  assert.equal(copy.validate("demo").valid, false);
  assert.deepEqual(copy.validate("demo").missing, [digest]);
  const canceled = execute(copy, core, {
    command: "cancel",
    requestId: "close",
    runId: "demo",
  });
  assert.equal(
    canceled.state,
    "canceled",
    "Nothing launched, so cancel closes it",
  );
  assert.deepEqual(counts(), [0, 0]);
});
