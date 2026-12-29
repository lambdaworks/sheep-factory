import { localCore } from "../support/core.ts";
import { panelCommand } from "../../src/panel/bridge.ts";
import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { cpSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { workspace } from "../support/checkout.ts";
import { git } from "../../src/delivery/git.ts";
import { seed, demoTask } from "../../src/delivery/demo.ts";
import { create, worktreeName } from "../../src/delivery/intake.ts";
import { resolveFactory } from "../../src/factory/resolve.ts";
import {
  active,
  importFactory,
  showFactory,
} from "../../src/factory/revisions.ts";
import { followCommit, trustChanges } from "../../src/factory/follow.ts";
import { revisionHistory } from "../../src/activation/service.ts";
import { snapshot } from "../../src/panel/snapshot.ts";
import { quality } from "../../src/quality/report.ts";
import { configure } from "../../src/machine/schedules.ts";
import { Store } from "../../src/storage/store.ts";

const prompt = "stages/implement.md";

function fixture(t: TestContext) {
  const { root, open, cwd } = workspace(t);
  const project = join(root, "app");
  seed(project);
  const dir = join(project, ".factory");
  cpSync(join(cwd, "examples/reminders"), dir, { recursive: true });
  git(project, "add", ".factory");
  git(project, "commit", "-qm", "Factory");
  const store = open(project);
  const { revision } = importFactory(store, resolveFactory(dir), true);
  const edit = (path: string, change: (text: string) => string) =>
    writeFileSync(
      join(dir, path),
      change(readFileSync(join(dir, path), "utf8")),
    );
  const commit = (message: string) => {
    git(project, "add", "-A");
    git(project, "commit", "-qm", message);
    return git(project, "rev-parse", "HEAD");
  };
  return { store, project, dir, revision, edit, commit };
}

test("a committed prompt change becomes the active factory", (t) => {
  const { store, dir, revision, edit, commit } = fixture(t);
  edit(prompt, (text) => text + "Name the failing command.\n");
  const head = commit("Sharpen the build prompt");
  const next = resolveFactory(dir).revision;
  assert.notEqual(next, revision);

  const first = snapshot(store);
  assert.deepEqual(first.committed, {
    status: "activated",
    commit: head,
    revision: next,
  });
  assert.equal(first.activeRevision, next);
  assert.equal(first.generation, 2);
  const latest = revisionHistory(store).history[0]!;
  assert.equal(latest.kind, "commit");
  assert.equal(latest.kind === "commit" && latest.source, head);
  assert.equal(latest.previous, revision);
  assert.deepEqual(snapshot(store).committed, {
    status: "current",
    commit: head,
  });
});

test("uncommitted factory edits stay out until a commit or a draft run", (t) => {
  const { store, revision, edit } = fixture(t);
  edit(prompt, (text) => text + "Draft only.\n");
  const view = snapshot(store);
  assert.equal(view.activeRevision, revision);
  assert.equal(view.committed.status, "current");
  assert.equal(view.dirty, true);
  assert.deepEqual(view.repository?.activeChanges, [prompt]);
  assert.deepEqual(view.repository?.uncommitted, [prompt]);
  assert.equal(view.repository?.activeCommitted, true);

  const run = create(store, "draft-run", demoTask, undefined, {
    base: view.base,
    revision,
    taskType: "Bug fix",
    draft: true,
  });
  assert.notEqual(run.revision, revision);
  assert.equal(run.draftFactory, true);
  assert.equal(active(store).activeRevision, revision);
  assert.match(
    showFactory(store, run.revision).manifest.blueprint.stages[1]!.prompt,
    /Draft only/,
  );
  assert.equal(
    quality(store, {}).cases.filter((r) => r.runId === "draft-run").length,
    0,
  );
});

test("a commit that widens permissions waits for owner review", (t) => {
  const { store, revision, edit, commit } = fixture(t);
  edit("factory.yaml", (text) =>
    text.replace("name: reminders", "name: reminder-app"),
  );
  edit("workers/builder/worker.md", (text) =>
    text.replace("name: reminders", "name: reminder-app"),
  );
  const head = commit("Rename the repository");
  const { repository } = snapshot(store);
  assert.ok(repository?.activeChanges?.includes("factory.yaml"));
  assert.deepEqual(repository?.uncommitted, []);
  assert.equal(repository?.activeCommitted, false);
  const result = followCommit(store);
  assert.equal(result.status, "review");
  assert.ok(
    result.status === "review" && result.changes.includes("repository"),
  );
  assert.equal(result.status === "review" && result.commit, head);
  assert.equal(active(store).activeRevision, revision);
  assert.throws(
    () => create(store, "blocked"),
    /changes the factory's repository\. Review it under Factory → History/,
  );
  assert.equal(followCommit(store).status, "review");
});

test("a local activation survives the first commit check", (t) => {
  const { store, dir, edit } = fixture(t);
  edit(prompt, (text) => text + "Activated locally.\n");
  const local = importFactory(store, resolveFactory(dir)).revision;
  store.db
    .prepare(
      "UPDATE factory_bindings SET revision=?,generation=generation+1 WHERE project_id=?",
    )
    .run(local, store.projectId);
  store.db
    .prepare("UPDATE factory_checkout SET saved=? WHERE project_id=?")
    .run(local, store.projectId);
  assert.equal(followCommit(store).status, "current");
  assert.equal(active(store).activeRevision, local);
});

test("a symbolic link in the base commit doesn't stop the run", (t) => {
  const { store, project, commit } = fixture(t);
  symlinkSync("../elsewhere", join(project, "node_modules"));
  commit("Add a link");
  assert.doesNotThrow(() => create(store, "linked"));
});

test("only permission-bearing fields count as trust changes", () => {
  const base = {
    settings: { checks: [{ id: "node-test" }] },
    workers: {
      builder: { role: "implement", harness: { type: "codex", model: "a" } },
    },
    repository: { owner: "local", name: "app" },
  } as any;
  const model = structuredClone(base);
  model.workers.builder.harness.model = "b";
  assert.deepEqual(trustChanges(base, model), []);
  const role = structuredClone(base);
  role.workers.builder.role = "custom";
  assert.deepEqual(trustChanges(base, role), ["worker roles and harnesses"]);
  const hooks = { ...base, execution: { workers: {} } };
  assert.deepEqual(trustChanges(base, hooks), ["write permissions and hooks"]);
});

test("an enabled schedule follows a committed prompt change", (t) => {
  const { store, edit, commit } = fixture(t);
  configure(store, "nightly", "add", {
    zone: "UTC",
    time: "12:01",
    adapter: "demo",
  });
  configure(store, "nightly", "enable");
  edit(prompt, (text) => text + "Keep the schedule.\n");
  commit("Tune the prompt");
  assert.equal(followCommit(store).status, "activated");
  const row = store.db
    .prepare("SELECT spec,enabled FROM schedules WHERE project_id=? AND id=?")
    .get(store.projectId, "nightly")!;
  const { activeRevision, generation } = active(store);
  assert.equal(row.enabled, 1);
  assert.equal(JSON.parse(String(row.spec)).generation, generation);
  assert.equal(JSON.parse(String(row.spec)).revision, activeRevision);
});

test("a linked worktree opens the project that owns its factory", (t) => {
  const { store, project } = fixture(t);
  const linked = join(project, "..", "app-task");
  git(project, "worktree", "add", "-q", "--detach", linked);
  const other = new Store(store.root, Date.now, linked);
  t.after(() => other.close());
  assert.equal(other.projectRoot, project);
  assert.equal(other.worktree, linked);
  assert.equal(other.projectId, store.projectId);
  const run = create(store, "look", demoTask);
  const inside = new Store(store.root, Date.now, run.work);
  t.after(() => inside.close());
  assert.equal(inside.projectId, store.projectId);
  assert.equal(
    store.db.prepare("SELECT count(*) AS n FROM projects").get()!.n,
    1,
  );
});

test("run worktrees are named after the task", () => {
  assert.equal(
    worktreeName("Write a post for <LambdaWorks LinkedIn Page / Instagram>"),
    "write-a-post-for-lambdaworks-linkedin",
  );
  assert.equal(worktreeName("Café menü fix"), "cafe-menu-fix");
  assert.equal(worktreeName("!!!"), "run");
  assert.equal(worktreeName("x".repeat(60)), "x".repeat(40));
});

test("intake previews edited models, blocks stale drafts and requires review for a harness change", (t) => {
  const { store, revision, edit } = fixture(t);
  const { core } = localCore();
  const intake = () => panelCommand(store.root, core, "intake").result;
  edit("factory.yaml", (s) => s.replace("gpt-6.2-sol", "gpt-5.4"));
  const preview = intake();
  assert.equal(preview.draftGraph.workers.builder.model, "gpt-5.4");
  assert.equal(preview.graph.workers.builder.model, "gpt-6.2-sol");
  assert.equal(active(store).activeRevision, revision);
  edit(prompt, (s) => s + "New instructions.\n");
  assert.throws(
    () =>
      create(store, "stale", demoTask, undefined, {
        base: preview.base,
        revision,
        taskType: "Bug fix",
        draft: preview.draftGraph.revision,
      }),
    /edits changed/,
  );
  edit("factory.yaml", (s) => s.replace("type: codex", "type: pi"));
  assert.match(intake().draftIssue, /worker roles and harnesses/);
});
