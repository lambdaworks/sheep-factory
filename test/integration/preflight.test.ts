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
  const { base } = seed(project, { factory: true });
  const factory = resolveFactory(join(project, ".factory"));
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
  const original = process.env.SHEEP_FACTORY_CODEX;
  t.after(() => {
    if (original === undefined) delete process.env.SHEEP_FACTORY_CODEX;
    else process.env.SHEEP_FACTORY_CODEX = original;
  });
  process.env.SHEEP_FACTORY_CODEX = join(project, "missing");
  assert.match(send().error!.message, /SHEEP_FACTORY_CODEX/);
  process.env.SHEEP_FACTORY_CODEX = process.execPath;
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

test("schedule preview works offline without file prompts or worker calls", (t) => {
  const { store, send, terminals, core } = fixture(t);
  core.capabilities = () => {
    throw Error("offline");
  };
  const daily = { key: "daily", time: "09:00", zone: "UTC" };
  const preview = send({ daily });
  assert.ok(preview.ok, preview.error?.message);
  assert.equal(preview.result.next.length, 3);
  assert.equal(preview.result.files, undefined);
  assert.equal(preview.result.auth, undefined);
  assert.match(
    send({ daily: { ...daily, zone: "Wrong/Zone" } }).error!.message,
    /zone/,
  );
  assert.equal(send({ command: "suggestFiles" }).error!.code, "unsupported");
  assert.equal(
    send({ daily, task: { ...demoTask, files: ["a.js"] } }).ok,
    false,
  );
  assert.equal(store.db.prepare("SELECT 1 FROM schedules").get(), undefined);
  assert.equal(terminals.size, 0);
});
