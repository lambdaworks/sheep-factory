import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import {
  cpSync,
  readFileSync,
  writeFileSync,
  existsSync,
  unlinkSync,
  symlinkSync,
} from "node:fs";
import { join } from "node:path";
import { workspace } from "../support/checkout.ts";
import { localCore } from "../support/core.ts";
import { git } from "../../src/delivery/git.ts";
import { seed } from "../../src/delivery/demo.ts";
import { resolveFactory } from "../../src/factory/resolve.ts";
import { active, importFactory } from "../../src/factory/revisions.ts";
import { mutate } from "../../src/panel/bridge.ts";
import { snapshot } from "../../src/panel/snapshot.ts";
import { factoryCommand } from "../../src/factory/cli.ts";

const prompt = "stages/implement.md",
  yaml = "factory.yaml";
function fixture(t: TestContext) {
  const { root, open, cwd } = workspace(t);
  const project = join(root, "app");
  seed(project);
  const dir = join(project, ".factory");
  cpSync(join(cwd, "examples/reminders"), dir, { recursive: true });
  git(project, "add", ".factory");
  git(project, "commit", "-qm", "Factory");
  const store = open(project);
  const { revision: base } = importFactory(store, resolveFactory(dir), true);
  const { core } = localCore();
  const send = (
    command: string,
    input: object = {},
    requestId = randomUUID(),
  ) =>
    mutate(store, core, {
      version: 1,
      requestId,
      projectId: store.projectId,
      command,
      ...input,
    });
  const file = (path: string) => join(dir, path);
  const read = (path: string) => readFileSync(file(path), "utf8");
  const original = read(prompt);
  const edits = [
    {
      path: yaml,
      content: read(yaml).replace("maxAttempts: 3", "maxAttempts: 4"),
    },
    { path: prompt, content: original + "Verify the command.\n" },
  ];
  const input = {
    mode: "edit",
    base,
    source: base,
    generation: 1,
    token: null,
    edits,
  };
  const review = (options: object = {}) => {
    const request = { ...input, ...options };
    const result = send("reviewFactory", request);
    assert.ok(result.comparison, JSON.stringify(result));
    return {
      ...result,
      request: {
        ...request,
        comparison: result.comparison,
        candidate: result.candidate,
      },
    };
  };
  return {
    cwd,
    root,
    store,
    send,
    project,
    dir,
    base,
    read,
    file,
    original,
    edits,
    input,
    review,
  };
}

test("review survives identical Git checkouts, save only leaves activation and the index alone", (t) => {
  const { project, dir, store, send, base, read, edits, review } = fixture(t);
  const worker = read("workers/builder/worker.md");
  const { token } = send("autosaveFactory", {
    token: null,
    source: base,
    edits,
    visual: null,
  });
  const preview = factoryCommand(store.root, ["status"]);
  assert.ok(preview && "draft" in preview);
  assert.deepEqual(preview.draft, {
    source: base,
    changed: [yaml, prompt],
    unfinished: false,
  });
  const r = review({ token });
  assert.ok(r.modelPlan.stages.length);
  assert.equal(r.repository.writes, 2);
  git(project, "switch", "-qc", "same-files");
  writeFileSync(join(project, "other"), "unrelated");
  git(project, "add", "other");
  const index = git(project, "diff", "--cached");
  const id = randomUUID(),
    request = { ...r.request, saveOnly: true };
  const saved = send("activateFactory", request, id);
  assert.deepEqual(send("activateFactory", request, id), saved);
  assert.equal(active(store).activeRevision, base);
  assert.equal(resolveFactory(dir).revision, r.candidate);
  assert.equal(read("workers/builder/worker.md"), worker);
  assert.equal(git(project, "diff", "--cached"), index);
  assert.equal(send("openFactoryDraft", { source: base }).source, r.candidate);
  const status = factoryCommand(store.root, ["status"]);
  assert.ok(status && "repository" in status);
  assert.equal(status.repository?.revision, r.candidate);
  const activate = review({ mode: "disk", edits: [] });
  assert.equal(activate.repository.writes, 0);
  send("activateFactory", activate.request);
  assert.deepEqual(active(store), {
    activeRevision: r.candidate,
    generation: 2,
  });
  const restore = review({
    mode: "revision",
    base: r.candidate,
    generation: 2,
    source: base,
    edits: [],
  });
  assert.equal(restore.kind, "restore");
  send("activateFactory", restore.request);
  assert.equal(resolveFactory(dir).revision, base);
  assert.equal(active(store).generation, 3);
});

test("external edits and deletions share comparison, retain private edits and require fresh review", (t) => {
  const { store, project, send, base, read, file, original, edits, review } =
    fixture(t);
  const { token } = send("saveFactoryDraft", {
    source: base,
    token: null,
    edits,
  });
  const r = review({ token });
  git(project, "switch", "-qc", "changed-files");
  const external = original + "Offline retry test.\n";
  writeFileSync(file(prompt), external);
  git(project, "commit", "-qam", "Change prompt");
  git(project, "switch", "-q", "main");
  git(project, "switch", "-q", "changed-files");
  assert.throws(() => send("activateFactory", r.request), /changed/);
  const conflict = review({ token });
  assert.equal(conflict.repository.conflicts[0].disk, external);
  assert.throws(() => send("activateFactory", conflict.request));
  const resolution = {
    fingerprint: conflict.repository.fingerprint,
    choices: { [prompt]: "combine" },
  };
  const combined = review({ token, resolution });
  assert.equal(combined.repository.conflicts.length, 0);
  assert.match(
    combined.changes.find((x: { path: string }) => x.path === prompt).patch,
    /Offline retry test/,
  );
  unlinkSync(file(prompt));
  assert.throws(() => send("activateFactory", combined.request));
  const view = snapshot(store);
  assert.equal(view.committed.status, "activated");
  assert.equal(view.generation, 2);
  assert.deepEqual(view.repository?.deleted, [prompt]);
  const followed = { base: view.activeRevision, generation: 2 };
  const deleted = review({ token, ...followed });
  assert.equal(deleted.repository.conflicts[0].disk, null);
  assert.equal(send("openFactoryDraft", { source: base }).token, token);
  assert.equal(existsSync(file(prompt)), false);
  const recreate = review({
    token,
    ...followed,
    resolution: {
      fingerprint: deleted.repository.fingerprint,
      choices: { [prompt]: "draft" },
    },
  });
  assert.equal(
    recreate.changes.find((x: { path: string }) => x.path === prompt).kind,
    "Added",
  );
  send("activateFactory", recreate.request);
  assert.equal(read(prompt), edits[1]!.content);
});

test("fresh review combines prompt additions without clobbering either author", (t) => {
  const { file, send, read, original, review } = fixture(t);
  writeFileSync(file(prompt), original + "Test offline replay.\n");
  const r = review();
  const combined = review({
    resolution: {
      fingerprint: r.repository.fingerprint,
      choices: { [prompt]: "combine" },
    },
  });
  send("activateFactory", combined.request);
  assert.equal(
    read(prompt),
    original + "Test offline replay.\nVerify the command.\n",
  );
});
test("receipt failure rolls back files and leaves the draft available for retry", (t) => {
  const { store, base, dir, send, edits, review } = fixture(t);
  const { token } = send("saveFactoryDraft", {
    source: base,
    token: null,
    edits,
  });
  const r = review({ token });
  store.db.exec(
    "CREATE TRIGGER fail_save BEFORE INSERT ON receipts BEGIN SELECT RAISE(ABORT,'fail save'); END;",
  );
  assert.throws(() => send("activateFactory", r.request), /fail save/);
  assert.equal(resolveFactory(dir).revision, base);
  assert.equal(send("openFactoryDraft", { source: base }).token, token);
  store.db.exec("DROP TRIGGER fail_save");
  send("activateFactory", r.request);
  assert.equal(resolveFactory(dir).revision, r.candidate);
});
test("repository writes refuse symlinks even after the diff was reviewed", (t) => {
  const { root, send, file, review, original } = fixture(t);
  const r = review(),
    outside = join(root, "outside");
  writeFileSync(outside, original);
  unlinkSync(file(prompt));
  symlinkSync(outside, file(prompt));
  assert.throws(() => send("activateFactory", r.request), /symbolic/);
  assert.equal(readFileSync(outside, "utf8"), original);
});

test("a killed writer restores only its own files and never activates a partial save", (t) => {
  const {
    cwd,
    project,
    store,
    base,
    original,
    edits,
    file,
    read,
    send,
    review,
  } = fixture(t);
  const { token } = send("saveFactoryDraft", {
    source: base,
    token: null,
    edits,
  });
  const r = review({ token });
  const command = {
    version: 1,
    requestId: randomUUID(),
    projectId: store.projectId,
    command: "activateFactory",
    ...r.request,
  };
  const child = spawnSync(
    process.execPath,
    [
      "--input-type=module",
      "-e",
      `
 import fs from "node:fs"
 import {syncBuiltinESMExports} from "node:module"
 import {Store} from ${JSON.stringify(join(cwd, "src/storage/store.ts"))}
 import {mutate} from ${JSON.stringify(join(cwd, "src/panel/bridge.ts"))}
 const store=new Store(${JSON.stringify(store.root)})
 const link=fs.linkSync
 fs.linkSync=(...args)=>{link(...args);process.exit(73)}
 syncBuiltinESMExports()
 mutate(store,{},${JSON.stringify(command)})
 `,
    ],
    { cwd: project, encoding: "utf8", timeout: 15000 },
  );
  assert.equal(child.status, 73, child.stderr);
  assert.equal(read(yaml), edits[0]!.content);
  assert.equal(read(prompt), original);
  writeFileSync(file(prompt), "Owner edit after interruption.\n");
  const recovered = snapshot(store);
  assert.equal(recovered.interruptedSave, true);
  assert.equal(snapshot(store).interruptedSave, undefined);
  assert.equal(recovered.activeRevision, base);
  assert.match(read(yaml), /maxAttempts: 3/);
  assert.equal(read(prompt), "Owner edit after interruption.\n");
  assert.equal(send("openFactoryDraft", { source: base }).token, token);
  assert.equal(review({ token }).repository.conflicts[0].path, prompt);
});

test("reviewed prompt rename and removal leave unrelated files alone", (t) => {
  const { send, file, read, review, original, dir } = fixture(t);
  const path = "stages/build.md";
  writeFileSync(file("local-notes.txt"), "untouched");
  const r = review({
    edits: [
      { path: yaml, content: read(yaml).replace(prompt, path) },
      { path: prompt, content: null },
      { path, content: original },
    ],
  });
  assert.deepEqual(
    r.changes.map((x: { kind: string }) => x.kind),
    ["Modified", "Added", "Removed"],
  );
  send("activateFactory", r.request);
  assert.equal(existsSync(file(prompt)), false);
  assert.equal(read(path), original);
  assert.equal(resolveFactory(dir).revision, r.candidate);
  assert.equal(read("local-notes.txt"), "untouched");
});

test("Visual scalar edits preserve comments, line endings and unrelated YAML spacing", (t) => {
  const { send, read, file, review, base } = fixture(t);
  const text = read(yaml)
    .replace("maxAttempts: 3", "maxAttempts:   3  # attempts")
    .replace("model: gpt-6.2-sol", "model:    'gpt-6.2-sol'")
    .replaceAll("\n", "\r\n");
  writeFileSync(file(yaml), text);
  const disk = review({ mode: "disk", edits: [] });
  send("activateFactory", disk.request);
  const changes = send("visualFactory", {
    source: disk.candidate,
    edits: [],
    token: null,
    changes: { attempts: "4" },
    skills: [],
  });
  assert.notEqual(disk.candidate, base);
  assert.equal(
    changes.edits[0].content,
    text.replace("   3  # attempts", "   4  # attempts"),
  );
});

test("a later import cannot redirect repository writes", (t) => {
  const { root, send, review, dir, read, edits } = fixture(t);
  const other = join(root, "other");
  cpSync(dir, other, { recursive: true });
  const before = read(yaml);
  send("import", { directory: other });
  send("activateFactory", review().request);
  assert.equal(readFileSync(join(other, yaml), "utf8"), before);
  assert.equal(read(yaml), edits[0]!.content);
});

test("restore rechecks disk changes and separates writes from the activation diff", (t) => {
  const { send, review, file, read, base, original } = fixture(t);
  const saved = review();
  send("activateFactory", saved.request);
  const restore = () =>
    review({
      mode: "revision",
      source: base,
      base: saved.candidate,
      generation: 2,
      edits: [],
    });
  const stale = restore();
  const newer = original + "External change.\n";
  writeFileSync(file(prompt), newer);
  assert.throws(() => send("activateFactory", stale.request), /changed/);
  assert.equal(read(prompt), newer);
  const current = restore();
  assert.match(current.changes[1].patch, /External change/);
  assert.doesNotMatch(
    current.repository.activation[1].patch,
    /External change/,
  );
  send("activateFactory", current.request);
  assert.equal(read(prompt), original);
});

test("a schema 18 checkout keeps the first bound factory across activations and later imports", (t) => {
  const { store, send, review, dir, root, base } = fixture(t);
  const saved = review();
  send("activateFactory", saved.request);
  const other = join(root, "other");
  cpSync(dir, other, { recursive: true });
  send("import", { directory: other });
  store.db.exec(
    "DROP TABLE mcp_probes; DROP TABLE mcp_approvals; ALTER TABLE project_settings DROP COLUMN activity; ALTER TABLE project_settings DROP COLUMN parallel; ALTER TABLE occurrences DROP COLUMN pid; DROP TABLE machine_identity; DROP TABLE factory_disconnects; DROP TABLE live_events; DROP TABLE webhook_receipts; DROP TABLE event_deliveries; DROP TABLE event_intake; DROP TABLE event_grants; DROP TABLE factory_checkout; PRAGMA user_version=18",
  );
  const status = factoryCommand(store.root, ["status"]);
  assert.ok(status && "repository" in status);
  assert.equal(status.repository?.directory, dir);
  assert.equal(status.repository?.saved, base);
  assert.equal(status.repository?.source, saved.candidate);
  assert.deepEqual(status.repository?.changed, []);
});

test("an orphaned binding cannot silently activate a private revision", (t) => {
  const { store, send, review, read } = fixture(t);
  const before = read(yaml);
  const { request } = review();
  store.db
    .prepare("DELETE FROM factory_checkout WHERE project_id=?")
    .run(store.projectId);
  assert.throws(() => send("activateFactory", request), /no factory folder/);
  assert.equal(read(yaml), before);
  assert.equal(
    store.db.prepare("SELECT generation FROM factory_bindings").get()
      ?.generation,
    1,
  );
});

for (const action of ["import", "refresh"])
  test(
    "CLI " +
      action +
      " finishes an interrupted save before reading the factory files",
    (t) => {
      const {
        cwd,
        project,
        store,
        base,
        original,
        edits,
        dir,
        read,
        send,
        review,
      } = fixture(t);
      const { token } = send("saveFactoryDraft", {
        source: base,
        token: null,
        edits,
      });
      const command = {
        version: 1,
        requestId: randomUUID(),
        projectId: store.projectId,
        command: "activateFactory",
        ...review({ token }).request,
      };
      const child = spawnSync(
        process.execPath,
        [
          "--input-type=module",
          "-e",
          `
 import fs from "node:fs"
 import {syncBuiltinESMExports} from "node:module"
 import {Store} from ${JSON.stringify(join(cwd, "src/storage/store.ts"))}
 import {mutate} from ${JSON.stringify(join(cwd, "src/panel/bridge.ts"))}
 const store=new Store(${JSON.stringify(store.root)})
 const link=fs.linkSync
 fs.linkSync=(...args)=>{link(...args);process.exit(73)}
 syncBuiltinESMExports()
 mutate(store,{},${JSON.stringify(command)})
 `,
        ],
        { cwd: project, encoding: "utf8", timeout: 15000 },
      );
      assert.equal(child.status, 73, child.stderr);
      assert.equal(read(yaml), edits[0]!.content);
      if (action === "import") {
        const imported = factoryCommand(store.root, ["import", dir]);
        assert.equal(Reflect.get(imported, "revision"), base);
      } else
        assert.throws(
          () => factoryCommand(store.root, ["refresh"]),
          /--source/,
        );
      assert.equal(read(prompt), original);
      assert.notEqual(read(yaml), edits[0]!.content);
      assert.equal(snapshot(store).interruptedSave, undefined);
    },
  );
