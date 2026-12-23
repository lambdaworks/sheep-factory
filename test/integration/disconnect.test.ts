import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import {
  existsSync,
  writeFileSync,
  readFileSync,
  renameSync,
  symlinkSync,
  cpSync,
} from "node:fs";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { seed } from "../../src/delivery/demo.ts";
import { git } from "../../src/delivery/git.ts";
import {
  active,
  bindFactory,
  importFactory,
  listRevisions,
} from "../../src/factory/revisions.ts";
import { resolveFactory } from "../../src/factory/resolve.ts";
import { checkout } from "../../src/factory/repository.ts";
import { mutate } from "../../src/panel/bridge.ts";
import { snapshot } from "../../src/panel/snapshot.ts";
import { spaceActivity } from "../../src/panel/spaces.ts";
import { workspace } from "../support/checkout.ts";
import { localCore } from "../support/core.ts";
import { panelElements } from "../support/panel-elements.ts";
import { reviewRemoval } from "../../src/factory/disconnect.ts";

function fixture(t: TestContext, folder = ".factory") {
  const { root, open } = workspace(t);
  const project = join(root, "example");
  seed(project, { factory: folder === ".factory" });
  const directory = join(project, folder);
  if (folder !== ".factory")
    cpSync("examples/reminders", directory, { recursive: true });
  const store = open(project);
  const { core } = localCore();
  const { revision } = importFactory(store, resolveFactory(directory), true);
  const send = (command: string, input = {}) =>
    mutate(store, core, {
      version: 1,
      projectId: store.projectId,
      requestId: randomUUID(),
      command,
      ...input,
    });
  const remove = (mode: string, comparison: string, requestId = randomUUID()) =>
    send("removeFactory", { mode, comparison, requestId });
  return { root, project, directory, store, revision, send, remove };
}

test("disconnect preserves files and history, pauses permissions and reconnects at a fresh generation", (t) => {
  const { store, project, directory, revision, send, remove } = fixture(t);
  const { db, projectId } = store;
  db.prepare(
    "INSERT INTO schedules(project_id,id,spec,enabled,cursor) VALUES(?,'morning','{}',1,0)",
  ).run(projectId);
  db.prepare(
    "INSERT INTO occurrences(project_id,id,instant,status,detail) VALUES(?,'morning',0,'pending','')",
  ).run(projectId);
  db.prepare(
    "INSERT INTO event_grants(project_id,trigger_id,review) VALUES(?,'daily','ok')",
  ).run(projectId);
  const review = send("reviewRemoval") as ReturnType<typeof reviewRemoval>;
  assert.ok(review.files.includes("factory.yaml"));
  const request = randomUUID();
  const result = remove("disconnect", review.comparison, request);
  assert.deepEqual(remove("disconnect", review.comparison, request), result);
  assert.throws(
    () => remove("delete", review.comparison, request),
    /already used/,
  );
  assert.equal(active(store).activeRevision, null);
  assert.equal(checkout(store), null);
  assert.equal(db.prepare("SELECT enabled FROM schedules").get()?.enabled, 0);
  assert.equal(
    db.prepare("SELECT status FROM occurrences").get()?.status,
    "stale",
  );
  assert.equal(db.prepare("SELECT * FROM event_grants").get(), undefined);
  assert.equal(git(project, "status", "--porcelain"), "");
  assert.equal(listRevisions(store)[0]?.digest, revision);
  assert.deepEqual(spaceActivity(store.root, [project]), [
    { root: project, setup: true },
  ]);
  const again = snapshot(store);
  assert.deepEqual(again.discovered, [directory]);
  assert.deepEqual(again.revisions, []);
  importFactory(store, resolveFactory(directory));
  assert.equal(snapshot(store).revisions[0]?.digest, revision);
  assert.equal(bindFactory(store, revision).generation, 2);
  assert.throws(() => remove("disconnect", review.comparison), /changed/);
  assert.equal(active(store).activeRevision, revision);
});

test("deletion uses only reviewed files, leaves unrelated content and Git staging alone, and supports retry", (t) => {
  const { store, project, directory, remove } = fixture(t);
  const other = join(directory, "notes.txt");
  writeFileSync(other, "keep");
  git(project, "add", ".factory/notes.txt");
  const index = git(project, "ls-files", "--stage");
  const { comparison, files } = reviewRemoval(store);
  assert.ok(files.length > 1);
  const id = randomUUID();
  const result = remove("delete", comparison, id);
  assert.deepEqual(result, { disconnected: true, deleted: files });
  assert.deepEqual(remove("delete", comparison, id), result);
  assert.equal(readFileSync(other, "utf8"), "keep");
  assert.equal(git(project, "ls-files", "--stage"), index);
  assert.match(
    git(project, "diff", "--name-status"),
    /D\s+\.factory\/factory.yaml/,
  );
  for (const file of files) assert.ok(!existsSync(join(directory, file)));
  assert.equal(active(store).activeRevision, null);
  assert.deepEqual(snapshot(store).discovered, []);
});

test("deleting a root factory never removes the project or its other files", (t) => {
  const { store, project, remove } = fixture(t, "");
  remove("delete", reviewRemoval(store).comparison);
  assert.ok(existsSync(join(project, "reminders.mjs")));
  assert.ok(existsSync(join(project, ".git")));
  assert.ok(!existsSync(join(project, "factory.yaml")));
  assert.equal(git(project, "status", "--porcelain"), "");
});

test("disk changes and symlinks invalidate deletion while allowing a safe disconnect", (t) => {
  const { store, directory, remove, root } = fixture(t, "custom");
  const path = join(directory, "factory.yaml");
  const review = reviewRemoval(store);
  writeFileSync(path, "edited");
  assert.throws(() => remove("delete", review.comparison), /changed/);
  assert.ok(active(store).activeRevision);
  const invalid = reviewRemoval(store);
  assert.ok(invalid.issue);
  assert.throws(() => remove("delete", invalid.comparison), /unavailable/);
  const saved = join(root, "saved");
  renameSync(path, saved);
  symlinkSync(saved, path);
  const link = reviewRemoval(store);
  assert.ok(link.issue);
  assert.throws(() => remove("delete", link.comparison), /unavailable/);
  remove("disconnect", link.comparison);
  assert.equal(readFileSync(saved, "utf8"), "edited");
});

test("a private draft saved after preview protects the disconnected project from losing edits", (t) => {
  const { store, directory, revision, send, remove } = fixture(t);
  const review = reviewRemoval(store);
  send("saveFactoryDraft", {
    source: revision,
    token: null,
    edits: [{ path: "factory.yaml", content: "unfinished: [" }],
  });
  assert.match(reviewRemoval(store).blocked, /draft/);
  for (const mode of ["disconnect", "delete"])
    assert.throws(() => remove(mode, review.comparison), /draft/);
  assert.equal(active(store).activeRevision, revision);
  assert.ok(existsSync(join(directory, "factory.yaml")));
});

test("active work blocks removal even after a successful preview", (t) => {
  const { store, directory, remove } = fixture(t);
  const review = reviewRemoval(store);
  store.db
    .prepare("INSERT INTO tasks VALUES(?,'task','demo')")
    .run(store.projectId);
  store.db
    .prepare("INSERT INTO runs VALUES(?,'run','task',1,'running','{}','now')")
    .run(store.projectId);
  assert.match(reviewRemoval(store).blocked, /active runs/);
  for (const mode of ["disconnect", "delete"])
    assert.throws(() => remove(mode, review.comparison), /active runs/);
  assert.ok(active(store).activeRevision);
  assert.ok(existsSync(join(directory, "factory.yaml")));
});

test("a failed receipt rolls back every deletion and restores the binding", (t) => {
  const { store, project, remove } = fixture(t);
  const { comparison } = reviewRemoval(store);
  store.db.exec(
    "CREATE TEMP TRIGGER reject_receipt BEFORE INSERT ON receipts BEGIN SELECT RAISE(ABORT,'failed receipt'); END",
  );
  assert.throws(() => remove("delete", comparison), /failed receipt/);
  assert.equal(git(project, "status", "--porcelain"), "");
  assert.ok(active(store).activeRevision);
  assert.equal(reviewRemoval(store).comparison, comparison);
  store.db.exec("DROP TRIGGER reject_receipt");
  remove("delete", comparison);
  assert.ok(!existsSync(join(project, ".factory")));
});

test("the dialog defaults to disconnect and only offers deletion after a clean review", async (t) => {
  const { actions, labels } = panelElements(t);
  const { dangerZone, removalDialog } = await import(
    new URL("../../mod/views/removal.js", import.meta.url).href
  );
  const review = {
    directory: "/project/.factory",
    files: ["factory.yaml"],
    comparison: "verified",
    issue: "",
    blocked: "",
  };
  const state = {
    online: true,
    data: { root: "/project" },
    removal: { mode: "disconnect", review },
  };
  const requests: unknown[] = [];
  const v = {
    state,
    reviewRemoval: () => requests.push("review"),
    submit: (_: unknown, a: object) => requests.push(a),
  };
  dangerZone(v);
  actions.get("remove-factory")!();
  removalDialog(v);
  actions.get("confirm-removal")!();
  actions.get("removal-delete")!();
  removalDialog(v);
  assert.ok(labels.includes("factory.yaml"));
  actions.get("confirm-removal")!();
  assert.deepEqual(requests, [
    "review",
    { command: "removeFactory", mode: "disconnect", comparison: "verified" },
    { command: "removeFactory", mode: "delete", comparison: "verified" },
  ]);
  state.removal.mode = "disconnect";
  review.issue = "Files changed";
  removalDialog(v);
  actions.get("removal-delete")!();
  assert.equal(state.removal.mode, "disconnect");
  actions.clear();
  review.blocked = "Active run";
  removalDialog(v);
  assert.ok(!actions.has("confirm-removal"));
});
