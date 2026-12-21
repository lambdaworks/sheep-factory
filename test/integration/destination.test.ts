import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { randomUUID } from "node:crypto";
import {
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
