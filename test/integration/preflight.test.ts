import { fixturePlanner } from "../support/file-planner.ts";
import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { workspace } from "../support/checkout.ts";
import { localCore } from "../support/core.ts";
import { demoTask, seed } from "../../src/delivery/demo.ts";
import { git } from "../../src/delivery/git.ts";
import { bindFactory, importFactory } from "../../src/factory/revisions.ts";
import { resolveFactory } from "../../src/factory/resolve.ts";
import { panelCommand } from "../../src/panel/bridge.ts";

function fixture(t: TestContext) {
  const { root, open } = workspace(t),
    project = join(root, "project with spaces");
  const { base } = seed(project);
  const factory = resolveFactory("examples/reminders");
  const store = open(project);
  const { revision } = importFactory(store, factory);
  bindFactory(store, revision);
  const { core, terminals } = localCore();
  const draft = {
    command: "preflight",
    version: 1,
    requestId: "preview",
    runId: "run",
    expectedVersion: 0,
    projectId: store.projectId,
    base,
    revision,
    generation: 1,
    adapter: "codex",
    taskType: "Bug fix",
    task: demoTask,
    daily: null,
  };
  const send = (values: object = {}) => {
    const { token, path } = panelCommand(store.root, core, "prepare").result;
    writeFileSync(path, JSON.stringify({ ...draft, ...values }));
    return panelCommand(store.root, core, "send", token);
  };
  return { store, project, core, terminals, send };
}

test("review checks the exact checkout and adapter without creating a receipt, delivery or worktree", (t) => {
  const { store, project, core, terminals, send } = fixture(t);
  const before = git(project, "worktree", "list");
  const original = process.env.HERDR_FACTORY_CODEX;
  t.after(() => {
    if (original === undefined) delete process.env.HERDR_FACTORY_CODEX;
    else process.env.HERDR_FACTORY_CODEX = original;
  });
  process.env.HERDR_FACTORY_CODEX = join(project, "missing");
  assert.match(send().error!.message, /HERDR_FACTORY_CODEX/);
  process.env.HERDR_FACTORY_CODEX = process.execPath;
  core.codexCredential = () => "missing";
  assert.match(send().error!.message, /CODEX_API_KEY/);
  const demo = send({ adapter: "demo" });
  assert.ok(demo.ok, demo.error?.message);
  assert.equal(demo.result.auth, "demo");
  assert.equal(send({ generation: 2 }).error!.code, "stale");
  assert.equal(send({ projectId: "wrong" }).error!.code, "forbidden");
  assert.equal(send({ base: "stale" }).error!.code, "stale");
  core.capabilities = () => {
    throw Error("disconnected");
  };
  assert.match(send({ adapter: "demo" }).error!.message, /Core is unavailable/);
  assert.equal(git(project, "worktree", "list"), before);
  assert.equal(terminals.size, 0);
  for (const table of ["receipts", "deliveries", "schedules"])
    assert.equal(store.db.prepare("SELECT 1 FROM " + table).get(), undefined);
});

test("review normalizes picked paths, checks new tests at HEAD and previews paused schedules without Core", (t) => {
  const { store, project, send, core } = fixture(t);
  core.capabilities = () => {
    throw Error("offline");
  };
  const daily = { key: "daily", time: "08:00", zone: "Europe/Belgrade" };
  const preview = (files: string[]) =>
    send({ daily, task: { ...demoTask, files } });
  const result = preview([
    join(project, "reminders.mjs"),
    "./test/retry.test.js",
  ]).result;
  assert.deepEqual(result.files, ["reminders.mjs", "test/retry.test.js"]);
  assert.equal(result.next.length, 3);
  assert.equal(result.auth, undefined);
  assert.match(
    send({ daily: { ...daily, zone: "Wrong/Zone" } }).error!.message,
    /zone/,
  );
  assert.match(preview(["test.test.js", "../other"]).error!.message, /entry 2/);
  assert.match(preview(["reminders.mjs"]).error!.message, /regression/);
  assert.match(
    preview(["retry.test.js", "./retry.test.js"]).error!.message,
    /Duplicate/,
  );
  writeFileSync("retry.test.js", "export {};");
  git(project, "add", "retry.test.js");
  git(project, "commit", "-qm", "Existing test");
  assert.match(
    send({
      base: git(project, "rev-parse", "HEAD"),
      daily,
      task: { ...demoTask, files: ["retry.test.js"] },
    }).error!.message,
    /already exist/,
  );
  assert.equal(store.db.prepare("SELECT 1 FROM schedules").get(), undefined);
});

test("suggestions disclose only eligible names and reject unsafe or stale scopes without dispatch", (t) => {
  const { store, project, core, terminals, send } = fixture(t);
  const prior = process.env.HERDR_FACTORY_CODEX;
  t.after(() => {
    if (prior === undefined) delete process.env.HERDR_FACTORY_CODEX;
    else process.env.HERDR_FACTORY_CODEX = prior;
  });
  process.env.HERDR_FACTORY_CODEX = fixturePlanner(join(project, "..")).planner;
  core.codexCredential = () => "configured";
  writeFileSync(".env", "never include");
  writeFileSync("old.test.js", "export {};");
  git(project, "add", "-f", ".env", "old.test.js");
  git(project, "commit", "-qm", "test inventory");
  writeFileSync("untracked.js", "not committed");
  const draft = {
    command: "suggestFiles",
    base: git(project, "rev-parse", "HEAD"),
    task: { ...demoTask, files: [] },
  };
  let files = demoTask.files;
  let calls = 0;
  core.planFiles = (_root, input) => {
    calls++;
    assert.deepEqual(input.paths.sort(), ["old.test.js", "reminders.mjs"]);
    assert.ok(!JSON.stringify(input).includes("rows.push"));
    return { proposal: { files, reason: "Handle retries." } };
  };
  assert.equal(send({ ...draft, base: "stale" }).error?.code, "stale");
  assert.equal(send({ ...draft, generation: 2 }).error?.code, "stale");
  assert.equal(send({ ...draft, adapter: "demo" }).ok, false);
  assert.match(
    send({
      ...draft,
      daily: { key: "daily", time: "08:00", zone: "Wrong/Zone" },
    }).error!.message,
    /zone/,
  );
  assert.equal(send({ ...draft, daily: {} }).ok, false);
  assert.equal(calls, 0);
  for (const invalid of [
    "../other",
    "untracked.js",
    "old.test.js",
    "*.mjs",
    ".env",
    "reminders.mjs",
  ]) {
    files = [...demoTask.files, invalid];
    assert.equal(send(draft).ok, false, invalid);
  }
  assert.equal(calls, 6);
  files = ["reminders.mjs"];
  assert.match(send(draft).error!.message, /regression/);
  files = demoTask.files;
  const daily = send({
    ...draft,
    daily: { key: "daily", time: "08:00", zone: "Europe/Belgrade" },
  });
  assert.ok(daily.ok, daily.error?.message);
  assert.equal(daily.result.next.length, 3);
  core.planFiles = () => {
    git(project, "commit", "--allow-empty", "-qm", "changed during proposal");
    return { proposal: { files, reason: "Handle retries." } };
  };
  assert.equal(send(draft).error?.code, "stale");
  assert.equal(terminals.size, 0);
  for (const table of ["receipts", "deliveries", "schedules"])
    assert.equal(store.db.prepare("SELECT 1 FROM " + table).get(), undefined);
});

test("daily suggestions rank a bounded inventory and save only the confirmed list", (t) => {
  const { store, project, core, send } = fixture(t);
  const prior = process.env.HERDR_FACTORY_CODEX;
  t.after(() => {
    if (prior === undefined) delete process.env.HERDR_FACTORY_CODEX;
    else process.env.HERDR_FACTORY_CODEX = prior;
  });
  const { planner, proposal } = fixturePlanner(join(project, ".."));
  process.env.HERDR_FACTORY_CODEX = planner;
  core.codexCredential = () => "configured";
  for (let index = 0; index < 301; index++)
    writeFileSync("a" + index + ".mjs", "export {};");
  git(project, "add", ".");
  git(project, "commit", "-qm", "Add unrelated files");
  let calls = 0;
  core.planFiles = (_root, input) => {
    calls++;
    assert.equal(input.paths.length, 300);
    assert.equal(input.paths[0], "reminders.mjs");
    return { proposal };
  };
  const daily = { key: "weekday", time: "08:00", zone: "Europe/Belgrade" };
  const draft = {
    command: "suggestFiles",
    base: git(project, "rev-parse", "HEAD"),
    task: { ...demoTask, files: [] },
    daily,
  };
  const suggested = send(draft);
  assert.ok(suggested.ok, suggested.error?.message);
  const { token, path } = panelCommand(store.root, core, "prepare").result;
  const files = [...suggested.result.files, "extra.mjs"];
  writeFileSync(
    path,
    JSON.stringify({
      command: "schedule",
      requestId: "save",
      version: 1,
      projectId: store.projectId,
      key: daily.key,
      operation: "add",
      revision: suggested.result.revision,
      generation: suggested.result.generation,
      spec: {
        time: daily.time,
        zone: daily.zone,
        adapter: "codex",
        taskType: "Bug fix",
        task: { ...demoTask, files },
      },
    }),
  );
  const saved = panelCommand(store.root, core, "send", token);
  assert.ok(saved.ok, saved.error?.message);
  const row = store.db.prepare("SELECT enabled, spec FROM schedules").get()!;
  assert.equal(row.enabled, 0);
  assert.deepEqual(JSON.parse(String(row.spec)).task.files, files);
  assert.match(send(draft).error!.message, /new schedule ID/);
  assert.equal(calls, 1);
});
