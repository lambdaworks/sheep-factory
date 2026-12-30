import os from "node:os";
import { syncBuiltinESMExports } from "node:module";
import { workspace } from "../support/checkout.ts";
import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { promisify } from "node:util";
import { execFile, spawnSync } from "node:child_process";
import { automationSchedules } from "../../src/machine/automation-schedules.ts";
import { fixtureCatalog } from "../support/catalog.ts";
import { openDraft } from "../../src/factory/editor.ts";
import { reviewFactory } from "../../src/activation/manual.ts";
import {
  writeFileSync,
  existsSync,
  renameSync,
  mkdirSync,
  symlinkSync,
} from "node:fs";
import { join, resolve } from "node:path";
import { Store } from "../../src/storage/store.ts";
import { localCore } from "../support/core.ts";
import { seed, demoTask } from "../../src/delivery/demo.ts";
import { create, cancel, clean } from "../../src/delivery/engine.ts";
import { load } from "../../src/delivery/records.ts";
import { benchmarkDemo } from "../support/benchmark-fixture.ts";
import { active, importFactory } from "../../src/factory/revisions.ts";
import { resolveFactory } from "../../src/factory/resolve.ts";
import { projects, manage, capacity } from "../../src/projects/registry.ts";
import { admit } from "../../src/delivery/queue.ts";
import { calendar } from "../../src/machine/calendar.ts";
import {
  configure,
  history,
  tick,
  schedules,
} from "../../src/machine/schedules.ts";
import {
  bridgeFailure,
  grant,
  remote,
  serve,
  destinations,
} from "../../src/machine/remote.ts";
import {
  generate,
  experiment,
  suggestions,
} from "../../src/improve/generate.ts";
import { panelCommand, mutate } from "../../src/panel/bridge.ts";

const { core } = localCore();
function fixture(t: TestContext) {
  const { root: tmp, open: openStore } = workspace(t);
  let clock = Date.parse("2026-03-07T12:00Z");
  const open = (path: string) => openStore(path, () => clock);
  function project(key: string) {
    const dir = join(tmp, key);
    mkdirSync(dir);
    const repo = join(dir, "service");
    const { base } = seed(repo, { factory: true });
    const store = open(repo);
    const { revision } = importFactory(
      store,
      resolveFactory(join(repo, ".factory")),
      true,
    );
    return { store, repo, base, revision };
  }
  return {
    tmp,
    open,
    project,
    advance: (minutes: number) => (clock += minutes * 60000),
  };
}
test("same-name checkout isolation, aliases, capacity, stale actions and explicit move", (t) => {
  const { project, tmp, open } = fixture(t);
  const a = project("a");
  manage(a.store, "counts", "on");
  manage(a.store, "limit", "1");
  create(a.store, "same");
  const b = project("b");
  assert.notEqual(a.store.projectId, b.store.projectId);
  assert.throws(() => load(b.store, "same"), /Unknown/);
  assert.throws(
    () =>
      mutate(b.store, core, {
        version: 1,
        requestId: "old",
        projectId: a.store.projectId,
        command: "decide",
      }),
    /Project changed/,
  );
  assert.equal(create(b.store, "same").state, "queued");
  manage(b.store, "limit", "2");
  assert.deepEqual(admit(b.store), ["same"]);
  assert.equal(create(b.store, "second").state, "queued");
  const listing = projects(b.store);
  assert.equal(listing.used, 2);
  assert.deepEqual(
    listing.projects.map((r) => r.runs),
    [1, null],
  );
  cancel(b.store, core, "same");
  clean(b.store, "same");
  const alias = join(tmp, "alias");
  symlinkSync(a.repo, alias);
  assert.equal(open(alias).projectId, a.store.projectId);
  assert.equal(load(a.store, "same").state, "running");
  cancel(a.store, core, "same");
  clean(a.store, "same");
  const moved = join(tmp, "moved");
  process.chdir(tmp);
  renameSync(a.repo, moved);
  const next = open(moved);
  assert.throws(() => manage(next, "rebind", b.store.projectId), /original/);
  next.db
    .prepare(
      "INSERT INTO runner_queue (project_id,request_id,run_id,controller,request,assignment,receipt,updated) VALUES (?, 'start', 'remote', ?, '{}', ?, ?, 0)",
    )
    .run(
      next.projectId,
      next.root,
      '{"name":"runner"}',
      '{"state":"running","version":1}',
    );
  assert.throws(
    () => manage(next, "rebind", a.store.projectId),
    /new project history/,
  );
  assert.equal(
    next.db
      .prepare("SELECT run_id FROM runner_queue WHERE project_id=?")
      .get(next.projectId)?.run_id,
    "remote",
  );
  next.db
    .prepare("DELETE FROM runner_queue WHERE project_id=?")
    .run(next.projectId);
  const live = (kind: string) =>
    next.db
      .prepare("INSERT INTO live_events VALUES (?,'paid',?,0,'now','null','')")
      .run(a.store.projectId, kind);
  live("plan");
  assert.throws(
    () => manage(next, "rebind", a.store.projectId),
    /Close active work/,
  );
  live("cancel");
  manage(next, "rebind", a.store.projectId);
  assert.equal(active(open(moved)).activeRevision, a.revision);
  assert.equal(load(next, "same").state, "canceled");
  seed(a.repo);
  assert.notEqual(open(a.repo).projectId, a.store.projectId);
});
test("daily wall clock skips spring gap, chooses earlier fall hour and handles half-hour offsets", () => {
  const instants = (zone: string, time: string, start: string, end: string) =>
    calendar({ time, zone }, Date.parse(start), Date.parse(end)).map((t) =>
      new Date(t).toISOString(),
    );
  assert.deepEqual(
    instants("America/New_York", "02:30", "2026-03-07", "2026-03-10"),
    ["2026-03-07T07:30:00.000Z", "2026-03-09T06:30:00.000Z"],
  );
  assert.deepEqual(
    instants("America/New_York", "01:30", "2026-11-01", "2026-11-02"),
    ["2026-11-01T05:30:00.000Z"],
  );
  assert.deepEqual(
    instants("Asia/Kolkata", "07:00", "2026-03-01", "2026-03-02"),
    ["2026-03-01T01:30:00.000Z"],
  );
});
test("the schedule-only panel read scopes rows and bounds history without a project snapshot", (t) => {
  const { project, open } = fixture(t);
  const a = project("one");
  const b = project("two");
  const daily = { zone: "UTC", time: "12:01", adapter: "demo" };
  configure(a.store, "daily", "add", daily);
  configure(b.store, "private", "add", daily);
  for (let i = 1; i <= 8; i++)
    a.store.db
      .prepare("INSERT INTO occurrences VALUES(?,?,?,?,?,NULL,NULL)")
      .run(a.store.projectId, "daily", i * 60000, "missed", "event " + i);
  open(a.repo);
  const read = () => panelCommand(a.store.root, core, "schedules").result;
  const first = read();
  assert.equal(first.projectId, a.store.projectId);
  assert.equal(first.root, a.store.projectRoot);
  assert.equal(first.activeRevision, a.revision);
  assert.equal(first.generation, 1);
  assert.equal(first.schedules.length, 1);
  const row = first.schedules[0];
  assert.equal(row.id, "daily");
  assert.equal(row.enabled, false);
  assert.equal(row.next.length, 5);
  assert.deepEqual(
    row.recent.map((item: { detail: string }) => item.detail),
    ["event 8", "event 7", "event 6", "event 5", "event 4"],
  );
  assert.equal(history(a.store, "daily").length, 8);
  assert.deepEqual(
    panelCommand(a.store.root, core, "projects").result.directory.schedules,
    first.schedules,
  );
  for (const key of [
    "graph",
    "base",
    "changes",
    "runs",
    "directory",
    "codex",
    "dirty",
  ])
    assert.ok(!(key in first));
  configure(a.store, "daily", "enable");
  assert.equal(read().schedules[0].enabled, true);
  open(b.repo);
  assert.equal(read().schedules[0].id, "private");
});

test("paused schedules, missed slots, coalescing, restart and disable preserve a single running delivery", async (t) => {
  const { project, advance, open } = fixture(t);
  const { store, repo } = project("schedule");
  const tickNow = () => tick(store, core, () => {});
  const spec = { zone: "UTC", time: "12:01", adapter: "demo" };
  assert.throws(
    () => configure(store, "invalid", "add", { ...spec, zone: "Nowhere" }),
    /zone/,
  );
  assert.equal(configure(store, "daily", "add", spec)?.enabled, false);
  advance(1);
  await tickNow();
  assert.equal(history(store, "daily").length, 0);
  configure(store, "daily", "enable");
  advance(1441);
  await tickNow();
  assert.equal(history(store, "daily")[0]?.status, "missed");
  advance(1439);
  await tickNow();
  const run = String(history(store, "daily")[0]?.runId);
  assert.equal(load(store, run).state, "running");
  const other = open(repo);
  await tick(other, core, () => {});
  assert.equal(other.db.prepare("SELECT count(*) n FROM receipts").get()?.n, 1);
  advance(1440);
  await tickNow();
  advance(1440);
  await tickNow();
  assert.deepEqual(
    history(store, "daily").map((r) => r.status),
    ["coalesced", "pending", "submitted", "missed"],
  );
  configure(store, "daily", "disable");
  assert.equal(history(store, "daily")[1]?.status, "disabled");
  assert.equal(schedules(other)[0]?.enabled, false);
  assert.equal(load(store, run).state, "running");
});
test("new schedules store task intent and legacy restrictions never expand silently", async (t) => {
  const { project, advance } = fixture(t);
  const { store } = project("legacy");
  const spec = {
    adapter: "codex",
    zone: "UTC",
    time: "12:01",
    taskType: "Documentation",
    task: { task: "Check README", acceptance: "Current usage", seconds: 90 },
  };
  const saved = configure(store, "daily", "add", spec)!;
  assert.equal(saved.enabled, false);
  assert.deepEqual(saved.spec, {
    ...spec,
    revision: active(store).activeRevision,
    generation: 1,
  });
  configure(store, "daily", "enable");
  store.db.prepare("UPDATE schedules SET spec=? WHERE id='daily'").run(
    JSON.stringify({
      ...saved.spec,
      task: { ...spec.task, files: ["README.md", "retry.test.js"] },
    }),
  );
  advance(1);
  await tick(store, core, () => assert.fail("unexpected launch"));
  assert.equal(history(store, "daily")[0]?.status, "stale");
  assert.equal(schedules(store)[0]?.enabled, false);
  assert.throws(() => configure(store, "daily", "enable"), /new schedule/);
});
test("generate one scoped edit from discovery and judge on frozen holdouts without activation", async (t) => {
  const { tmp, open, advance } = fixture(t);
  const demo = benchmarkDemo(join(tmp, "bench"));
  const store = open(demo.root);
  const { revision } = importFactory(
    store,
    resolveFactory(demo.baseline),
    true,
  );
  assert.equal(suggestions(store)[0]?.kind, "duplicates");
  assert.throws(() => generate(store, "records", "suite", "reviewer"));
  assert.equal(
    generate(store, "records", "suite", "worker").file,
    "workers/builder/worker.md",
  );
  const result = await experiment(store, [
    "trial",
    "records",
    "suite",
    "retry",
  ]);
  assert.equal(result.report.verdict, "eligible");
  assert.equal(result.draft.candidate, resolveFactory(demo.candidate).revision);
  configure(store, "compare", "add", {
    time: "12:01",
    zone: "UTC",
    adapter: "experiment",
    suite: "records",
    source: "suite",
    target: "retry",
  });
  assert.throws(() => configure(store, "compare", "convert"));
  configure(store, "compare", "enable");
  configure(store, "later", "add", {
    time: "12:01",
    zone: "UTC",
    adapter: "benchmark",
    suite: "records",
    candidate: result.draft.candidate,
  });
  configure(store, "later", "enable");
  advance(1);
  // A benchmark that outlasts the minute must not turn later slots into misses.
  const ticking = tick(store, core, () => {});
  advance(5);
  await ticking;
  assert.equal(history(store, "compare")[0]?.status, "completed");
  assert.notEqual(history(store, "later")[0]?.status, "missed");
  assert.equal(active(store).activeRevision, revision);
});
test("destination rejects changed identities, recovers a lost reply once and never falls back", (t) => {
  const { project } = fixture(t);
  const local = project("client").store;
  const { store, base, revision } = project("destination");
  const { projectId } = store;
  const read = grant(store, "read");
  const bridge = (_: string, msg: Parameters<typeof serve>[2]) =>
    serve(store, core, msg, () => {});
  const enroll = (token: string) =>
    remote(local, core, ["enroll", "lab", "trusted", projectId, token], bridge);
  enroll(read.identity!);
  const link = {
    version: 1,
    command: "linkMachine",
    projectId: local.projectId,
    requestId: "link",
    name: "lab",
    project: projectId,
    identity: read.identity,
  };
  assert.equal(destinations(local)[0]?.linked, false);
  assert.throws(
    () => mutate(local, core, { ...link, identity: "stale" }),
    /Enrollment changed/,
  );
  assert.deepEqual(mutate(local, core, link), { linked: "lab" });
  assert.deepEqual(mutate(local, core, link), { linked: "lab" });
  assert.equal(destinations(local)[0]?.linked, true);
  assert.equal(destinations(store)[0]?.linked, false);
  assert.throws(
    () => remote(local, core, ["start", "lab"], bridge),
    /read-only/,
  );
  const grantStart = grant(store, "start");
  assert.throws(
    () => remote(local, core, ["status", "lab"], bridge),
    /identity/,
  );
  remote(local, core, ["remove", "lab"]);
  assert.deepEqual(enroll(grantStart.identity!).runner?.adapters, ["demo"]);
  assert.equal(destinations(local)[0]?.linked, false);
  assert.throws(
    () => mutate(local, core, { ...link, requestId: "stale-link" }),
    /Enrollment changed/,
  );
  const request = {
    version: 1,
    requestId: "unique",
    runId: "remote",
    projectId,
    base,
    revision,
    expectedVersion: 0,
    taskType: "Bug fix",
    task: demoTask,
    adapter: "demo",
    command: "start",
  };
  const start = (send: NonNullable<Parameters<typeof remote>[3]>) =>
    remote(local, core, ["start", "lab"], send, () => request);
  assert.throws(
    () =>
      start((target: string, msg: Parameters<typeof serve>[2]) => {
        bridge(target, msg);
        return null;
      }),
    /Unknown delivery/,
  );
  const cached = remote(local, core, ["status", "lab"], () => null);
  assert.equal(cached.stale, true);
  assert.deepEqual(cached.capabilities, []);
  assert.throws(
    () =>
      remote(local, core, ["status", "lab"], (a, b) => ({
        ...bridge(a, b),
        version: 2,
      })),
    /protocol/,
  );
  assert.equal(start(bridge).receipt.runId, "remote");
  assert.equal(
    store.db
      .prepare("SELECT count(*) n FROM deliveries WHERE project_id=?")
      .get(projectId)?.n,
    1,
  );
  assert.throws(() => load(local, "remote"));
  grant(store, "off");
  assert.throws(() => start(bridge), /identity/);
  remote(local, core, ["remove", "lab"]);
  assert.equal(load(store, "remote").state, "running");
});

test("shared patterns require independent counts opt-in and hide raw evidence", (t) => {
  const { project } = fixture(t);
  const a = project("first"),
    b = project("second");
  for (const { store, revision } of [a, b]) {
    const db = store.db,
      p = store.projectId;
    for (let n = 0; n < 10; n++) {
      const task = "private-id-" + n;
      db.prepare(
        "INSERT INTO deliveries VALUES(?,?,?,1,'discarded','now')",
      ).run(p, task, revision);
      db.prepare(
        "INSERT INTO delivery_events VALUES(?,?,1,'owner_discard','now',?)",
      ).run(
        p,
        task,
        JSON.stringify({
          revision,
          adapter: "codex",
          decision: {
            reasonKind: "defect",
            reason: "duplicate private example",
          },
        }),
      );
    }
  }
  manage(a.store, "counts", "on");
  assert.deepEqual(projects(b.store).shared, []);
  manage(b.store, "counts", "on");
  const summary = projects(b.store);
  assert.equal(summary.shared[0]?.category, "duplicates");
  assert.equal(summary.shared[0]?.support.length, 2);
  assert.ok(!JSON.stringify(summary.shared).includes("private"));
  manage(a.store, "counts", "off");
  assert.deepEqual(projects(b.store).shared, []);
});

test("schedule preview and launchd arguments pin the project and reject a different checkout", async (t) => {
  const { project } = fixture(t);
  const { store } = project("timers");
  const { scheduleCommand } = await import("../../src/machine/schedules.ts");
  const { execFileSync } = await import("node:child_process");
  const agent = await scheduleCommand(store, core, ["agent"]);
  assert.ok(agent && "xml" in agent);
  const parsed = JSON.parse(
    execFileSync(
      "/usr/bin/plutil",
      ["-convert", "json", "-o", "-", "--", "-"],
      { input: agent.xml, encoding: "utf8" },
    ),
  );
  assert.equal(parsed.ProgramArguments.at(-1), store.projectId);
  assert.equal(parsed.EnvironmentVariables.SHEEP_FACTORY_HOME, store.root);
  assert.throws(() => scheduleCommand(store, core, ["tick", "wrong"]));
});

test("destination CLI on a separate store and process returns only pinned status", async (t) => {
  const { execFileSync, spawnSync } = await import("node:child_process");
  const cli = resolve("src/cli.ts");
  const { project, tmp } = fixture(t);
  const { store, repo } = project("destination");
  const listing = grant(store, "read");
  const client = new Store(join(tmp, "client-store"));
  t.after(() => client.close());
  const result = remote(
    client,
    core,
    ["enroll", "other", "trusted", listing.projectId, listing.identity!],
    (_, message) => {
      const reply = execFileSync(process.execPath, [cli, "remote", "serve"], {
        encoding: "utf8",
        cwd: repo,
        input: JSON.stringify(message),
        env: { ...process.env, SHEEP_FACTORY_HOME: store.root },
      });
      return { ...JSON.parse(reply), unexpected: "secret" };
    },
  );
  assert.equal(result.revision, active(store).activeRevision);
  assert.ok(!JSON.stringify(remote(client, core, ["list"])).includes("secret"));
  for (const entry of ["serve", "serve-machine"]) {
    const refused = spawnSync(process.execPath, [cli, "remote", entry], {
      encoding: "utf8",
      cwd: repo,
      input: JSON.stringify({
        version: 1,
        identity: listing.identity,
        projectId: listing.projectId,
        action: "detail",
        runId: "one",
      }),
      env: { ...process.env, SHEEP_FACTORY_HOME: store.root },
    });
    assert.equal(refused.status, 1);
    assert.equal(
      bridgeFailure(refused.stdout).message,
      "Remote management permission required.",
    );
  }
  assert.equal(bridgeFailure("SSH connection closed").code, "forbidden");
  assert.equal(
    bridgeFailure(
      '{"ok":false,"error":{"code":"no_start","message":"unknown"}}',
    ).code,
    "forbidden",
  );
  assert.throws(() =>
    remote(client, core, [
      "enroll",
      "other2",
      "-bad",
      listing.projectId,
      listing.identity!,
    ]),
  );
});

test("an open store keeps its original checkout across a change of working directory", (t) => {
  const { project } = fixture(t);
  const first = project("first");
  const second = project("second");
  assert.equal(process.cwd(), second.repo);
  const run = create(first.store, "pinned");
  assert.equal(run.root, first.repo);
  assert.equal(run.projectId, first.store.projectId);
  assert.throws(() => load(second.store, "pinned"), /Unknown delivery/);
  const request = {
    version: 1,
    requestId: "cancel",
    command: "cancel",
    projectId: first.store.projectId,
    runId: run.runId,
    expectedVersion: run.version,
  };
  assert.throws(
    () => mutate(first.store, core, { ...request, expectedVersion: 0 }),
    /advanced/,
  );
  const reply = mutate(first.store, core, request);
  assert.deepEqual(reply, {
    runId: run.runId,
    state: "canceled",
    version: run.version + 1,
  });
  assert.deepEqual(mutate(first.store, core, request), reply);
  assert.equal(cancel(first.store, core, run.runId).version, reply.version);
  clean(first.store, run.runId);
  assert.equal(process.cwd(), second.repo);
});
test("repository triggers require exact local approval and survive contention, pause and restart", async (t) => {
  const { tmp, open, advance } = fixture(t);
  const repo = join(tmp, "cron");
  seed(repo, { factory: true });
  const folder = join(repo, ".factory");
  for (const [name, extra, cron] of [
    ["audit", "", "* * * * *"],
    ["off", "enabled: false", "@daily"],
    ["other", "worker: builder", "@daily"],
    ["override", "model: gpt-5", "@daily"],
    ["invalid", "", "@every 5m"],
  ] as const) {
    const target = join(folder, "automations", name);
    mkdirSync(target, { recursive: true });
    const triggers = [
      {
        provider: "schedule",
        event: "cron_fired",
        schedule: { cron, name: "audit" },
      },
    ];
    if (name === "audit")
      triggers.push({
        provider: "schedule",
        event: "cron_fired",
        schedule: { cron, name: "second" },
      });
    writeFileSync(
      join(target, "automation.md"),
      "---\n" +
        extra +
        "\ntriggers: " +
        JSON.stringify(triggers) +
        "\n---\n\nInspect the changes.\n",
    );
  }
  const store = open(repo);
  const { revision } = importFactory(store, resolveFactory(folder), true);
  const rows = automationSchedules(store);
  assert.equal(rows.length, 6);
  const [first, second] = rows.filter((r) => r.spec.automation === "audit");
  assert.ok(first && second);
  assert.notEqual(first.id, second.id);
  assert.equal(first.issue, undefined);
  for (const row of rows.filter((r) => r !== first && r !== second)) {
    assert.ok(row.issue);
    assert.throws(() => configure(store, row.id, "authorize", row.review));
  }
  const read = () =>
    panelCommand(store.root, core, "schedules").result.schedules.find(
      (r: { id: string }) => r.id === first.id,
    );
  assert.equal(read().enabled, false);
  assert.equal(read().spec.repositoryEnabled, true);
  assert.deepEqual(
    panelCommand(store.root, core, "snapshot").result.scheduleCounts,
    { total: 6, enabled: 0 },
  );
  assert.throws(() => configure(store, first.id, "enable"));
  assert.throws(() => configure(store, first.id, "authorize", "wrong"));
  const prior = process.env.SHEEP_FACTORY_CODEX;
  t.after(() => {
    if (prior === undefined) delete process.env.SHEEP_FACTORY_CODEX;
    else process.env.SHEEP_FACTORY_CODEX = prior;
  });
  process.env.SHEEP_FACTORY_CODEX = fixtureCatalog(tmp);
  const offline = { ...core, codexCredential: () => "configured" as const };
  const run = (s: Store) => tick(s, offline, () => {});
  advance(1);
  await run(store);
  assert.equal(history(store, first.id).length, 0);
  const request = {
    command: "schedule",
    version: 1,
    projectId: store.projectId,
    requestId: "authorize-audit",
    revision,
    generation: 1,
    key: first.id,
    operation: "authorize",
    spec: first.review,
  };
  mutate(store, core, request);
  assert.equal(read().enabled, true);
  configure(store, second.id, "authorize", second.review);
  assert.deepEqual(
    panelCommand(store.root, core, "snapshot").result.scheduleCounts,
    { total: 6, enabled: 2 },
  );
  const due = schedules(store).find((r) => r.id === first.id)!.next[1]!;
  advance(2);
  const other = open(repo);
  const scheduler = new URL("../../src/machine/schedules.ts", import.meta.url);
  const storage = new URL("../../src/storage/store.ts", import.meta.url);
  const coreFixture = new URL("../support/core.ts", import.meta.url);
  const race = () =>
    promisify(execFile)(
      process.execPath,
      [
        "--input-type=module",
        "-e",
        `
    import { Store } from "${storage}";
    import { tick } from "${scheduler}";
    import { localCore } from "${coreFixture}";
    const db=new Store(process.argv[1],()=>Number(process.argv[2]));
    try {
      await tick(db,{...localCore().core,codexCredential:()=>"configured"},()=>{});
    } finally { db.close(); }
  `,
        store.root,
        String(store.now()),
      ],
      { cwd: repo },
    );
  await Promise.all([race(), race()]);
  const events = rows
    .filter((r) => r.spec.automation === "audit")
    .flatMap((r) => history(store, r.id));
  assert.deepEqual(events.map((e) => e.status).sort(), [
    "missed",
    "missed",
    "pending",
    "submitted",
  ]);
  assert.equal(
    events.find((e) => e.status === "submitted")!.utc,
    due.slice(0, 19).replace("T", " "),
  );
  const runId = String(events.find((e) => e.status === "submitted")!.runId);
  assert.equal(load(store, runId).task.task, "Inspect the changes.");
  assert.equal(
    store.db
      .prepare(
        "SELECT count(*) AS n FROM receipts WHERE project_id=? AND request_id=?",
      )
      .get(store.projectId, runId)?.n,
    1,
  );
  assert.equal(read().recent[0].status, history(store, first.id)[0]?.status);
  await run(open(repo));
  assert.equal(
    store.db.prepare("SELECT count(*) AS n FROM deliveries").get()!.n,
    1,
  );
  advance(1);
  await run(other);
  for (const row of [first, second]) configure(store, row.id, "pause");
  assert.equal(load(store, runId).state, "running");
  assert.ok(
    [first, second].some((r) =>
      history(store, r.id).some((e) => e.status === "coalesced"),
    ),
  );
  assert.ok(
    [first, second].every((r) =>
      history(store, r.id).some((e) => e.status === "disabled"),
    ),
  );
  mutate(store, core, request);
  assert.equal(read().enabled, false);
  configure(store, first.id, "authorize", first.review);
  store.db
    .prepare(
      "UPDATE factory_bindings SET generation=generation+1 WHERE project_id=?",
    )
    .run(store.projectId);
  advance(1);
  await run(store);
  assert.equal(read().enabled, false);
  assert.equal(read().stale, true);
  assert.throws(() => configure(store, first.id, "authorize", first.review));
});

test("daily conversion reviews a private draft, preserves intent, then retires the original at activation", (t) => {
  const { project } = fixture(t);
  const { store, repo, revision } = project("convert");
  const spec = {
    adapter: "codex",
    taskType: "Audit",
    zone: "UTC",
    time: "09:05",
    task: {
      task: "Inspect the changes.",
      acceptance: "No regressions.",
      seconds: 90,
      bugId: "test",
    },
  };
  configure(store, "daily", "add", spec);
  configure(store, "daily", "enable");
  configure(store, "wall", "add", { ...spec, zone: "Europe/Belgrade" });
  assert.throws(() => configure(store, "wall", "convert"));
  const local = schedules(store).find((r) => r.id === "daily");
  assert.ok(
    local && "convert" in local && local.convert && "review" in local.convert,
  );
  const preview = local.convert;
  assert.ok(preview.path);
  assert.throws(() => configure(store, "daily", "convert", "wrong"));
  configure(store, "daily", "convert", preview.review);
  const draft = openDraft(store, { source: revision });
  configure(store, "daily", "convert", preview.review);
  assert.equal(openDraft(store, { source: revision }).token, draft.token);
  assert.equal(existsSync(join(repo, ".factory", preview.path)), false);
  assert.ok(schedules(store).find((r) => r.id === "daily")?.enabled);
  const input = {
    mode: "edit",
    base: revision,
    source: revision,
    generation: 1,
    token: draft.token,
    edits: draft.edits,
  };
  const review = reviewFactory(store, input);
  assert.ok("candidate" in review && review.candidate);
  mutate(store, core, {
    ...input,
    version: 1,
    projectId: store.projectId,
    command: "activateFactory",
    requestId: "convert-activate",
    candidate: review.candidate,
    comparison: review.comparison,
  });
  const [row] = automationSchedules(store);
  assert.ok(row);
  assert.deepEqual(row.spec.task, spec.task);
  assert.equal(row.spec.taskType, spec.taskType);
  assert.equal(row.spec.cron, "5 9 * * *");
  assert.deepEqual(row.next, local.next);
  assert.ok(!schedules(store).some((r) => r.enabled));
  configure(store, row.id, "authorize", row.review);
  assert.throws(() => configure(store, "daily", "enable"));
  assert.equal(schedules(store).filter((r) => r.enabled).length, 1);
  assert.ok(schedules(store).some((r) => r.id === "wall"));
});

test("custom event previews, grants and receipts stay local through retries and changed generations", async (t) => {
  const { tmp, open } = fixture(t);
  const cli = resolve("src/cli.ts");
  const setup = (name: string) => {
    const repo = join(tmp, name);
    seed(repo, { factory: true });
    const factory = join(repo, ".factory");
    const dir = join(factory, "automations", "triage");
    mkdirSync(dir, { recursive: true });
    writeFileSync(
      join(dir, "automation.md"),
      "---\ntriggers:\n  - provider: custom\n    event: deployment.failed\n    filter: {service: reminders}\n  - provider: custom\n    event: deployment.failed\n    filter: {environment: production}\n  - provider: github\n    event: deployment.failed\n---\nReview the deployment.\n",
    );
    const store = open(repo);
    importFactory(store, resolveFactory(factory), true);
    return store;
  };
  const other = setup("other-events"),
    store = setup("events");
  const {
    eventTriggers,
    eventAccess,
    eventHistory,
    emitEvent,
    tickEvents,
    intakeState,
  } = await import("../../src/machine/events.ts");
  const [first, second] = eventTriggers(store);
  assert.ok(first && second);
  const event = "deployment.failed",
    payload = {
      service: "reminders",
      environment: "production",
      token: "private-value",
    };
  const runCli = (value: string, ...args: string[]) =>
    spawnSync(
      process.execPath,
      [cli, "event", "emit", event, "--id", "sample", ...args],
      {
        cwd: store.projectRoot,
        env: { ...process.env, SHEEP_FACTORY_HOME: store.root },
        encoding: "utf8",
        input: value,
      },
    );
  const preview = runCli(JSON.stringify(payload), "--dry-run");
  assert.equal(preview.status, 0, preview.stderr);
  assert.ok(!preview.stdout.includes(payload.token));
  const previewed = JSON.parse(preview.stdout).results;
  assert.equal(previewed.length, 2);
  assert.equal(
    previewed.filter((r: { routed: boolean }) => r.routed).length,
    1,
  );
  assert.equal(eventHistory(store, first.id).length, 0);
  for (const bad of [
    '["private-value"]',
    '{"private-value":',
    " ".repeat(65537),
  ]) {
    const result = runCli(bad);
    assert.equal(result.status, 1);
    assert.ok(!result.stderr.includes(payload.token));
  }
  assert.equal(runCli(JSON.stringify(payload)).status, 1);
  const access = {
    command: "eventAccess",
    version: 1,
    projectId: store.projectId,
    requestId: "approve",
    key: first.id,
    operation: "authorize",
    review: first.review,
  };
  assert.throws(() => mutate(other, core, access), /Project changed/);
  assert.throws(() => eventAccess(other, first.id, "authorize", first.review));
  mutate(store, core, access);
  assert.equal(eventTriggers(other)[0]?.enabled, false);
  const intake = intakeState(store);
  eventAccess(store, first.id, "pause", first.review);
  eventAccess(store, first.id, "authorize", first.review);
  const stale = emitEvent(
    store,
    core,
    event,
    "stale",
    payload,
    false,
    () => assert.fail("lost authorization"),
    intake,
  );
  assert.ok(!stale.dryRun);
  assert.equal(
    stale.results[0]?.detail,
    "Factory or access changed during intake.",
  );
  const prior = process.env.SHEEP_FACTORY_CODEX;
  t.after(() => {
    if (prior === undefined) delete process.env.SHEEP_FACTORY_CODEX;
    else process.env.SHEEP_FACTORY_CODEX = prior;
  });
  process.env.SHEEP_FACTORY_CODEX = fixtureCatalog(tmp);
  const offline = { ...core, codexCredential: () => "configured" as const };
  const dispatches: string[] = [];
  const observe = (_: Store, run: string) => {
    assert.ok(!store.db.isTransaction);
    dispatches.push(run);
  };
  const send = (key: string, data: object = payload, s = store) => {
    const result = emitEvent(
      s,
      offline,
      event,
      key,
      { ...data },
      false,
      observe,
    );
    assert.ok(!result.dryRun);
    return result;
  };
  assert.equal(send("sample").duplicate, true);
  assert.equal(dispatches.length, 0);
  assert.equal(send("skip", { service: "other" }).results.length, 0);
  assert.equal(send("skip").results.length, 0);
  assert.equal(send("same", payload, other).results[0]?.status, "rejected");
  eventAccess(store, second.id, "authorize", second.review);
  assert.equal(send("same").results.length, 1);
  const runId = dispatches[0]!;
  assert.ok(runId);
  assert.equal(load(store, runId).task.task, "Review the deployment.");
  assert.equal(send("same", payload, open(store.projectRoot)).duplicate, true);
  assert.deepEqual(dispatches, [runId, runId]);
  assert.equal(eventHistory(store, first.id)[0]?.status, "duplicate");
  assert.equal(eventHistory(store, first.id)[0]?.runId, runId);
  assert.equal(send("busy").results[0]?.status, "pending");
  eventAccess(store, first.id, "pause", first.review);
  mutate(store, core, access);
  assert.equal(eventTriggers(store)[0]?.enabled, false);
  assert.equal(eventHistory(store, first.id)[0]?.status, "rejected");
  assert.equal(send("pending").results[0]?.status, "pending");
  store.db
    .prepare(
      "UPDATE factory_bindings SET generation=generation+1 WHERE project_id=?",
    )
    .run(store.projectId);
  tickEvents(store, offline, observe);
  assert.equal(eventHistory(store, second.id)[0]?.status, "rejected");
  assert.throws(() =>
    eventAccess(store, second.id, "authorize", second.review),
  );
  assert.equal(send("changed").results[0]?.status, "rejected");
  const history = panelCommand(store.root, core, "events").result.eventRows;
  assert.equal(history[0].enabled, false);
  assert.ok(!JSON.stringify(history).includes(payload.token));
  assert.equal(
    store.db.prepare("SELECT count(*) AS n FROM deliveries").get()!.n,
    1,
  );
});

test("a schedule recovers when the clock moves back after a jump ahead", async (t) => {
  const { project, advance } = fixture(t);
  const { store } = project("clock");
  const tickNow = () => tick(store, core, () => {});
  configure(store, "daily", "add", {
    zone: "UTC",
    time: "12:01",
    adapter: "demo",
  });
  configure(store, "daily", "enable");
  // A tick ran while the clock was a year ahead, then the clock was corrected.
  store.db
    .prepare("UPDATE schedules SET cursor=cursor+? WHERE project_id=?")
    .run(365 * 24 * 60 * 60000, store.projectId);
  await tickNow();
  advance(1);
  await tickNow();
  assert.equal(history(store, "daily")[0]?.status, "submitted");
});

test("a benchmark claim left by a killed scheduler is closed on the next tick", async (t) => {
  const { project, advance } = fixture(t);
  const { store } = project("killed");
  configure(store, "nightly", "add", {
    zone: "UTC",
    time: "12:01",
    adapter: "demo",
  });
  const gone = spawnSync(process.execPath, ["-e", ""]).pid;
  const claim = (instant: number, pid: number) =>
    store.db
      .prepare("INSERT INTO occurrences VALUES(?,?,?,?,?,?,?)")
      .run(
        store.projectId,
        "nightly",
        instant,
        "claimed",
        "Benchmark running.",
        "experiment-" + instant,
        pid,
      );
  claim(1, gone);
  claim(2, process.pid);
  advance(1);
  await tick(store, core, () => {});
  const rows = history(store, "nightly");
  assert.deepEqual(
    rows.map((r) => [r.status, r.detail]),
    [
      ["claimed", "Benchmark running."],
      ["failed", "Interrupted before the benchmark finished."],
    ],
  );
});

test("a host rename keeps the project and its delivery capacity on one machine", (t) => {
  const { project, open } = fixture(t);
  const { store, repo } = project("rename");
  create(store, "busy");
  const before = capacity(store);
  assert.equal(before.used, 1);
  const original = store.projectId;
  t.mock.method(os, "hostname", () => "dhcp-renamed.local");
  syncBuiltinESMExports();
  t.after(() => {
    t.mock.restoreAll();
    syncBuiltinESMExports();
  });
  assert.equal(os.hostname(), "dhcp-renamed.local");
  const reopened = open(repo);
  assert.equal(reopened.projectId, original);
  assert.deepEqual(capacity(reopened), before);
});

test("a queued event survives an unavailable Core and links its retries to the run it starts", async (t) => {
  const { tmp, open } = fixture(t);
  const repo = join(tmp, "queued-events");
  seed(repo, { factory: true });
  const factory = join(repo, ".factory");
  const dir = join(factory, "automations", "triage");
  mkdirSync(dir, { recursive: true });
  writeFileSync(
    join(dir, "automation.md"),
    "---\ntriggers:\n  - provider: custom\n    event: deployment.failed\n---\nReview the deployment.\n",
  );
  const store = open(repo);
  importFactory(store, resolveFactory(factory), true);
  const { eventTriggers, eventAccess, eventHistory, emitEvent, tickEvents } =
    await import("../../src/machine/events.ts");
  const [trigger] = eventTriggers(store);
  assert.ok(trigger);
  eventAccess(store, trigger.id, "authorize", trigger.review);
  const prior = process.env.SHEEP_FACTORY_CODEX;
  t.after(() => {
    if (prior === undefined) delete process.env.SHEEP_FACTORY_CODEX;
    else process.env.SHEEP_FACTORY_CODEX = prior;
  });
  process.env.SHEEP_FACTORY_CODEX = fixtureCatalog(tmp);
  const offline = { ...core, codexCredential: () => "configured" as const };
  const runs: string[] = [];
  const observe = (_: Store, run: string) => {
    runs.push(run);
  };
  const emit = (key: string) =>
    emitEvent(
      store,
      offline,
      "deployment.failed",
      key,
      { service: "reminders" },
      false,
      observe,
    );
  const down = {
    ...offline,
    capabilities: (): never => {
      throw Error("spawn hc ENOENT");
    },
  };
  emitEvent(
    store,
    down,
    "deployment.failed",
    "late",
    { service: "reminders" },
    false,
    observe,
  );
  assert.equal(eventHistory(store, trigger.id)[0]?.status, "pending");
  await tick(store, down, observe);
  const waiting = eventHistory(store, trigger.id)[0];
  assert.equal(waiting?.status, "pending");
  assert.match(String(waiting?.detail), /Waiting to retry/);
  tickEvents(store, { ...offline, codexCredential: () => "missing" }, observe);
  assert.equal(eventHistory(store, trigger.id)[0]?.status, "pending");
  assert.match(
    String(eventHistory(store, trigger.id)[0]?.detail),
    /codex login/,
  );
  emit("late");
  assert.equal(eventHistory(store, trigger.id)[0]?.status, "duplicate");
  tickEvents(store, offline, observe);
  const [duplicate, original] = eventHistory(store, trigger.id);
  assert.equal(original?.status, "dispatched");
  assert.ok(original?.runId);
  assert.equal(duplicate?.runId, original?.runId);
  assert.deepEqual(runs, [original?.runId]);
});

test("a stop signal during a tick cancels the running benchmark and starts no other", async (t) => {
  const { tmp, open, advance } = fixture(t);
  const demo = benchmarkDemo(join(tmp, "bench"));
  const store = open(demo.root);
  importFactory(store, resolveFactory(demo.baseline), true);
  const candidate = importFactory(
    store,
    resolveFactory(demo.candidate),
  ).revision;
  for (const name of ["first", "second"]) {
    configure(store, name, "add", {
      time: "12:01",
      zone: "UTC",
      adapter: "benchmark",
      suite: "records",
      candidate,
    });
    configure(store, name, "enable");
  }
  advance(1);
  const planned = () =>
    store.db
      .prepare(
        "SELECT count(*) AS n FROM benchmark_events WHERE project_id=? AND kind='plan'",
      )
      .get(store.projectId)!.n;
  const timer = setInterval(() => {
    if (planned() === 1) {
      clearInterval(timer);
      process.emit("SIGTERM");
    }
  }, 5);
  t.after(() => {
    clearInterval(timer);
    process.exitCode = 0;
  });
  await tick(store, core, () => {});
  clearInterval(timer);
  assert.equal(process.exitCode, 130);
  process.exitCode = 0;
  assert.equal(planned(), 1);
  const outcomes = ["first", "second"]
    .map((name) => history(store, name)[0])
    .map((o) => [o?.status, o?.detail]);
  assert.deepEqual(outcomes.map(([s]) => s).sort(), ["canceled", "failed"]);
  assert.ok(
    outcomes.some(([, d]) => d === "Stopped before the benchmark started."),
  );
});

test("upgrading from schema 22 keeps the owner of a running benchmark claim", (t) => {
  const { project, open } = fixture(t);
  const { store, repo } = project("claims");
  configure(store, "nightly", "add", {
    zone: "UTC",
    time: "12:01",
    adapter: "demo",
  });
  store.db.exec(
    "DROP TABLE mcp_probes; DROP TABLE mcp_approvals; ALTER TABLE project_settings DROP COLUMN activity; ALTER TABLE project_settings DROP COLUMN parallel; DROP TABLE factory_disconnects; DROP TABLE live_events; DROP TABLE webhook_receipts; ALTER TABLE occurrences DROP COLUMN pid; ALTER TABLE factory_checkout DROP COLUMN committed; ALTER TABLE factory_checkout DROP COLUMN pending; PRAGMA user_version=22",
  );
  const insert = store.db.prepare(
    "INSERT INTO occurrences VALUES(?,?,?,?,?,NULL)",
  );
  const add = (instant: number, status: string, detail: string) =>
    insert.run(store.projectId, "nightly", instant, status, detail);
  add(1, "claimed", "Benchmark running in process 4321");
  add(2, "completed", "eligible");
  const rows = open(repo)
    .db.prepare("SELECT status,detail,pid FROM occurrences ORDER BY instant")
    .all()
    .map((r) => ({ ...r }));
  assert.deepEqual(rows, [
    { status: "claimed", detail: "Benchmark running.", pid: 4321 },
    { status: "completed", detail: "eligible", pid: null },
  ]);
});
