import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { spawnSync } from "node:child_process";
import { snapshot } from "../../src/panel/snapshot.ts";
import { randomUUID } from "node:crypto";
import {
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { workspace } from "../support/checkout.ts";
import { localCore } from "../support/core.ts";
import { seed } from "../../src/delivery/demo.ts";
import { git } from "../../src/delivery/git.ts";
import {
  active,
  factoryStatus,
  importFactory,
} from "../../src/factory/revisions.ts";
import { resolveFactory } from "../../src/factory/resolve.ts";
import { mutate } from "../../src/panel/bridge.ts";
import { reviewFactory } from "../../src/activation/manual.ts";
import { openEditor } from "../../src/factory/autosave.ts";

function fixture(t: TestContext) {
  const { root, open, cwd } = workspace(t);
  const project = join(root, "project");
  seed(project);
  const store = open(project);
  const { core } = localCore();
  const send = (command: string, input: object, requestId = randomUUID()) =>
    mutate(store, core, {
      version: 1,
      projectId: store.projectId,
      requestId,
      command,
      ...input,
    });
  const target = join(project, ".factory");
  const starter = (destination = target) => {
    const { revision } = send("createFactory", {
      destination,
      name: "reminders",
      model: "gpt-5",
      maxAttempts: 3,
      reasoning: "medium",
      shadowThreshold: 8.8,
    });
    return {
      mode: "edit",
      source: revision,
      base: null,
      generation: 0,
      edits: [],
      token: null,
      destination,
    };
  };
  const review = (
    input: ReturnType<typeof starter> | Record<string, unknown>,
  ) => {
    const result = reviewFactory(store, input);
    assert.ok("candidate" in result && result.files);
    const { comparison, candidate } = result;
    return {
      request: { ...input, comparison, candidate },
      files: result.files,
    };
  };
  return { project, target, root, cwd, store, send, starter, review };
}

test("creation is private until confirmed and a receipt retry creates exactly one factory", (t) => {
  const { project, target, store, send, starter, review } = fixture(t);
  const head = git(project, "rev-parse", "HEAD");
  const draft = starter();
  assert.throws(
    () => send("bind", { revision: draft.source }),
    /starter destination/,
  );
  const noFolder: Record<string, unknown> = { ...draft };
  delete noFolder.destination;
  assert.throws(() => reviewFactory(store, noFolder), /empty folder/);
  assert.equal(openEditor(store, draft).destination, target);
  const { request, files } = review(draft);
  assert.equal(files.length, 6);
  assert.equal(existsSync(target), false);
  assert.equal(active(store).activeRevision, null);
  const id = randomUUID();
  const result = send("activateFactory", request, id);
  assert.deepEqual(send("activateFactory", request, id), result);
  assert.equal(resolveFactory(target).revision, request.candidate);
  assert.deepEqual(active(store), {
    activeRevision: request.candidate,
    generation: 1,
  });
  assert.equal(factoryStatus(store).latest?.source, target);
  assert.equal(git(project, "rev-parse", "HEAD"), head);
  assert.equal(git(project, "diff", "--cached", "--name-only"), "");
  assert.deepEqual(
    git(project, "ls-files", "--others", "--exclude-standard")
      .split("\n")
      .sort(),
    files.map((f) => ".factory/" + f).sort(),
  );
});

test("an empty folder selected during import can receive a reviewed edited starter", (t) => {
  const { project, target, store, starter, send, review } = fixture(t);
  const directory = join(project, "ops", "My factory");
  mkdirSync(directory, { recursive: true });
  assert.deepEqual(send("previewImport", { directory }), {
    empty: true,
    directory,
  });
  assert.deepEqual(send("previewDestination", { directory }), { directory });
  const base = starter(directory);
  const edits = [
    { path: "stages/implement.md", content: "Verify the reminder time.\n" },
  ];
  const { token } = send("autosaveFactory", {
    source: base.source,
    token: null,
    edits,
    visual: null,
  });
  const { request } = review({ ...base, edits, token });
  assert.deepEqual(readdirSync(directory), []);
  assert.throws(
    () => send("activateFactory", { ...request, destination: target }),
    /review changed/i,
  );
  assert.throws(
    () => send("activateFactory", { ...request, edits: [] }),
    /review changed/i,
  );
  assert.equal(existsSync(target), false);
  assert.equal(active(store).activeRevision, null);
  send("activateFactory", request);
  assert.equal(resolveFactory(directory).revision, request.candidate);
  assert.equal(
    readFileSync(join(directory, edits[0]!.path), "utf8"),
    edits[0]!.content,
  );
});

test("changed, linked, outside and occupied destinations cannot replace user files", (t) => {
  const { project, root, store, starter, send, review } = fixture(t);
  const directory = join(project, "empty");
  mkdirSync(directory);
  const { request } = review(starter(directory));
  const prior = join(project, "prior");
  renameSync(directory, prior);
  mkdirSync(directory);
  assert.throws(() => send("activateFactory", request), /review changed/i);
  writeFileSync(join(directory, ".keep"), "mine");
  assert.throws(() => send("activateFactory", request), /not empty/);
  assert.equal(readFileSync(join(directory, ".keep"), "utf8"), "mine");
  const other = join(root, "other");
  mkdirSync(other);
  symlinkSync(other, join(project, "linked"));
  for (const path of [
    other,
    project,
    project + "/../other",
    join(project, "linked"),
    join(project, ".git"),
    join(project, "missing"),
    directory,
  ])
    assert.throws(() => send("previewDestination", { directory: path }));
  assert.deepEqual(readdirSync(other), []);
  assert.equal(active(store).activeRevision, null);
});

test("an external import cannot be used as a starter destination", (t) => {
  const { cwd, target, store, review } = fixture(t);
  const original = resolveFactory(join(cwd, "examples/reminders"));
  const source = importFactory(store, original).revision;
  assert.throws(
    () =>
      review({
        mode: "edit",
        source,
        base: null,
        generation: 0,
        edits: [],
        token: null,
        destination: target,
      }),
    /Only a new project starter/,
  );
  assert.equal(existsSync(target), false);
});

test("a failed receipt rolls back only the files created by setup", (t) => {
  const { store, starter, review, send, project } = fixture(t);
  const directory = join(project, "chosen");
  mkdirSync(directory);
  const { request } = review(starter(directory));
  store.db.exec(
    "CREATE TRIGGER fail_receipt BEFORE INSERT ON receipts BEGIN SELECT RAISE(ABORT,'failed receipt'); END;",
  );
  assert.throws(() => send("activateFactory", request), /failed receipt/);
  assert.equal(active(store).activeRevision, null);
  assert.deepEqual(readdirSync(directory), []);
  store.db.exec("DROP TRIGGER fail_receipt");
  send("activateFactory", request);
  assert.equal(active(store).activeRevision, request.candidate);
});

test("a fresh clone offers committed definitions without importing or running them", (t) => {
  const { root, cwd, open } = workspace(t);
  const project = join(root, "project"),
    clone = join(root, "clone");
  seed(project);
  cpSync(join(cwd, "examples/reminders"), join(project, ".factory"), {
    recursive: true,
  });
  git(project, "add", ".factory");
  git(project, "commit", "-qm", "Shared factory");
  git(root, "clone", "--no-local", "-q", project, clone);
  const store = open(clone);
  const before = snapshot(store);
  assert.deepEqual(before.discovered, [join(clone, ".factory")]);
  assert.equal(before.activeRevision, null);
  assert.deepEqual(before.revisions, []);
  assert.deepEqual(before.runs, []);
  assert.equal(
    store.db.prepare("SELECT count(*) AS n FROM schedules").get()?.n,
    0,
  );
  assert.equal(git(clone, "status", "--porcelain", "--ignored"), "");
  const custom = join(clone, "apps", "Custom workflow");
  cpSync(join(cwd, "examples/reminders"), custom, { recursive: true });
  cpSync(join(cwd, "examples/reminders"), clone, { recursive: true });
  symlinkSync(custom, join(clone, "linked"));
  git(clone, "add", ".");
  git(clone, "commit", "-qm", "Several factories");
  const choices = snapshot(store);
  assert.deepEqual(choices.discovered, [
    join(clone, ".factory"),
    clone,
    custom,
  ]);
  assert.deepEqual(choices.revisions, []);
  assert.equal(git(clone, "status", "--porcelain", "--ignored"), "");
  renameSync(custom, join(clone, "out"));
  symlinkSync(join(clone, "out"), custom);
  assert.deepEqual(snapshot(store).discovered, [
    join(clone, ".factory"),
    clone,
  ]);
});

// Terminate a separate writer while it owns the SQLite transaction, without
// giving the bridge a chance to run its finally block.
function interrupt(
  f: ReturnType<typeof fixture>,
  input: object,
  point: "link" | "receipt" = "link",
) {
  const { project, store, cwd } = f;
  const child = spawnSync(
    process.execPath,
    [
      "--input-type=module",
      "-e",
      `
    import fs from "node:fs";
    import {syncBuiltinESMExports} from "node:module";
    import {Store} from ${JSON.stringify(join(cwd, "src/storage/store.ts"))};
    import {mutate} from ${JSON.stringify(join(cwd, "src/panel/bridge.ts"))};
    const store=new Store(${JSON.stringify(store.root)});
    const link=fs.linkSync;
    const unlink=fs.unlinkSync;
    let n=0;
    fs.linkSync=(...args)=>{
      link(...args);
      if(++n===2 && ${point === "link"}) process.exit(73);
    };
    fs.unlinkSync=(path)=>{
      if(path.endsWith("/publication-"+store.projectId) && ${point === "receipt"}) process.exit(73);
      unlink(path);
    };
    syncBuiltinESMExports();
    mutate(store,{},${JSON.stringify({ version: 1, requestId: randomUUID(), projectId: store.projectId, command: "activateFactory", ...input })});
  `,
    ],
    { cwd: project, encoding: "utf8", timeout: 20000 },
  );
  assert.equal(child.status, 73, child.stderr);
}

test("starter recovery rolls back partial files and keeps a confirmed creation", (t) => {
  const f = fixture(t);
  const { store, target, review, starter } = f;
  const { request } = review(starter());
  interrupt(f, request);
  assert.ok(existsSync(join(target, "factory.yaml")));
  assert.equal(snapshot(store).activeRevision, null);
  assert.equal(existsSync(target), false);
  interrupt(f, request, "receipt");
  assert.equal(snapshot(store).activeRevision, request.candidate);
  assert.equal(resolveFactory(target).revision, request.candidate);
  assert.equal(factoryStatus(store).latest?.source, target);
});

test("recovering a killed starter leaves a post-crash owner edit and draft intact", (t) => {
  const f = fixture(t);
  const { store, target, send, review, starter } = f;
  const base = starter();
  const edits = [
    { path: "stages/implement.md", content: "Work in progress.\n" },
  ];
  const { token } = send("autosaveFactory", {
    source: base.source,
    token: null,
    edits,
    visual: null,
  });
  const { request } = review({ ...base, edits, token });
  interrupt(f, request);
  const touched = join(target, "factory.yaml");
  assert.ok(existsSync(touched));
  writeFileSync(touched, "owner change");
  assert.equal(snapshot(store).activeRevision, null);
  assert.equal(openEditor(store, base).token, token);
  assert.deepEqual(readdirSync(target), ["factory.yaml"]);
  assert.equal(readFileSync(touched, "utf8"), "owner change");
  assert.throws(() => send("activateFactory", request), /not empty/);
});

test("an external snapshot stays available for inspection but cannot become the active factory", (t) => {
  const { store, send, cwd, target } = fixture(t);
  const external = resolveFactory(join(cwd, "examples/reminders"));
  const { revision } = importFactory(store, external);
  assert.throws(() => send("bind", { revision }), /inside this checkout/);
  assert.throws(
    () => importFactory(store, external, true),
    /inside this checkout/,
  );
  assert.throws(
    () =>
      send("reviewFactory", {
        source: revision,
        mode: "edit",
        base: null,
        generation: 0,
        token: null,
        edits: [],
      }),
    /inside this checkout/,
  );
  assert.equal(active(store).activeRevision, null);
  assert.equal(existsSync(target), false);
  assert.equal(factoryStatus(store).latest?.revision, revision);
});

test("first setup checks the imported files again and rolls back a failed write", (t) => {
  const { store, send, cwd, target } = fixture(t);
  cpSync(join(cwd, "examples/reminders"), target, { recursive: true });
  const file = join(target, "factory.yaml");
  const original = readFileSync(file, "utf8");
  const { revision } = importFactory(store, resolveFactory(target));
  const edits = [
    {
      path: "factory.yaml",
      content: original.replace("maxAttempts: 3", "maxAttempts: 4"),
    },
  ];
  const { token } = send("saveFactoryDraft", {
    source: revision,
    edits,
    token: null,
  });
  const input = {
    mode: "edit",
    base: null,
    generation: 0,
    token,
    source: revision,
    edits,
  };
  const { candidate, comparison, setupFolder } = send("reviewFactory", input);
  assert.equal(setupFolder, target);
  const confirm = () =>
    send("activateFactory", { ...input, candidate, comparison });
  writeFileSync(file, original + "\n# external change\n");
  assert.throws(confirm, /changed on disk/);
  assert.throws(() => send("bind", { revision }), /changed on disk/);
  assert.match(readFileSync(file, "utf8"), /external change/);
  writeFileSync(file, original);
  store.db.exec(
    "CREATE TEMP TRIGGER stop_setup BEFORE INSERT ON receipts BEGIN SELECT RAISE(ABORT,'receipt failure'); END;",
  );
  assert.throws(confirm, /receipt failure/);
  assert.equal(readFileSync(file, "utf8"), original);
  assert.equal(active(store).activeRevision, null);
  assert.equal(openEditor(store, { source: revision }).token, token);
  store.db.exec("DROP TRIGGER stop_setup");
  confirm();
  assert.equal(resolveFactory(target).revision, candidate);
  assert.equal(snapshot(store).repository?.revision, candidate);
  assert.equal(active(store).activeRevision, candidate);
});
