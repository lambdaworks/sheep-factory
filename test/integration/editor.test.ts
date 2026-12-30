import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { join } from "node:path";
import { cpSync, readFileSync, writeFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { workspace } from "../support/checkout.ts";
import { localCore } from "../support/core.ts";
import { create } from "../../src/delivery/intake.ts";
import { load } from "../../src/delivery/records.ts";
import { seed } from "../../src/delivery/demo.ts";
import { panelCommand } from "../../src/panel/bridge.ts";
import { resolveFactory } from "../../src/factory/resolve.ts";
import {
  active,
  importFactory,
  showFactory,
} from "../../src/factory/revisions.ts";
import { digestOf } from "../../src/improve/replay.ts";
import { revisionHistory } from "../../src/activation/service.ts";
import { Store } from "../../src/storage/store.ts";

function fixture(t: TestContext, bound = true) {
  const { root, open } = workspace(t),
    checkout = join(root, "project");
  seed(checkout, { factory: true });
  const original = resolveFactory(join(checkout, ".factory"));
  const store = open(checkout);
  const { revision } = importFactory(store, original, bound);
  const { core } = localCore();
  const send = (
    command: string,
    input: object = {},
    requestId = randomUUID(),
  ) => {
    const { token, path } = panelCommand(store.root, core, "prepare").result;
    writeFileSync(
      path,
      JSON.stringify({
        command,
        projectId: store.projectId,
        version: 1,
        requestId,
        ...input,
      }),
    );
    return panelCommand(store.root, core, "send", token);
  };
  const file = (path: string) => original.source.files.get(path)!.toString();
  const yaml = file("factory.yaml");
  const edits = [
    {
      path: "factory.yaml",
      content: yaml.replace("model: gpt-6.2-sol", "model: experiment"),
    },
    {
      path: "stages/implement.md",
      content: "Write a failing example first.\n",
    },
  ];
  const edit = {
    base: bound ? revision : null,
    generation: bound ? 1 : 0,
    mode: "edit",
    source: revision,
    token: null,
    edits,
  };
  function review(input: object) {
    const reply = send("reviewFactory", input);
    assert.ok(reply.ok, reply.error?.message);
    const { comparison, candidate, changes } = reply.result;
    assert.ok(comparison, JSON.stringify(reply.result));
    return { changes, activate: { ...input, candidate, comparison } };
  }
  return { store, send, edit, file, yaml, review, checkout, revision };
}

test("drafts keep invalid edits private, survive reopening and detect conflicts", (t) => {
  const { store, send, edit, revision, checkout } = fixture(t);
  const draft = {
    source: revision,
    token: null,
    edits: [{ path: "factory.yaml", content: "broken: [" }],
  };
  const saved = send("saveFactoryDraft", draft);
  assert.ok(saved.ok, saved.error?.message);
  assert.equal(send("saveFactoryDraft", draft).error?.code, "stale");
  const reopened = new Store(store.root, Date.now, checkout);
  assert.ok(reopened.db.prepare("SELECT 1 FROM factory_drafts").get());
  reopened.close();
  const opened = send("openFactoryDraft", { source: revision }).result;
  assert.deepEqual(opened.edits, draft.edits);
  assert.equal(opened.token, saved.result.token);
  assert.equal(send("reviewFactory", edit).error?.code, "stale");
  const bad = send("reviewFactory", {
    ...edit,
    edits: draft.edits,
    token: opened.token,
  });
  assert.equal(bad.result.diagnostic.file, "factory.yaml");
  assert.equal(bad.result.diagnostic.line, 1);
  assert.equal(
    send("discardFactoryDraft", { token: null }).error?.code,
    "stale",
  );
  assert.ok(send("discardFactoryDraft", { token: opened.token }).ok);
  assert.equal(
    send("openFactoryDraft", { source: revision }).result.token,
    null,
  );
  assert.deepEqual(active(store), { activeRevision: revision, generation: 1 });
});

test("draft diagnostics name the file and line for references, roles, schema and transitions", (t) => {
  const { send, edit, yaml, store, revision } = fixture(t);
  const check = (content: string, path = "factory.yaml") =>
    send("reviewFactory", { ...edit, edits: [{ path, content }] }).result
      .diagnostic;
  for (const [from, to] of [
    ["stages/implement.md", "stages/missing.md"],
    ["to: implement", "to: missing"],
    ["maxAttempts: 3", "maxAttempts: 0"],
    ["reasoningLevel: medium", "reasoningLevel: invalid"],
  ]) {
    const error = check(yaml.replace(from!, to!));
    assert.equal(error.file, "factory.yaml", JSON.stringify(error));
    assert.equal(
      error.line,
      yaml.slice(0, yaml.indexOf(from!)).split("\n").length,
      JSON.stringify(error),
    );
  }
  const file = "workers/builder/worker.md";
  assert.equal(check("---\nworkerRole: [\n---\nTest", file).file, file);
  assert.equal(check("---\nworkerRole: implement\n---\n", file).field, "/body");
  for (const path of ["../factory.yaml", "unused.md", "/tmp/bad.md"])
    assert.equal(
      send("reviewFactory", { ...edit, edits: [{ path, content: "bad" }] }).ok,
      false,
    );
  assert.equal(active(store).activeRevision, revision);
});

test("manual activation binds exact reviewed bytes, preserves history and restores with a new generation", (t) => {
  const { store, send, edit, revision, review, yaml } = fixture(t);
  const { edits, source, token } = edit;
  const saved = send("saveFactoryDraft", { edits, source, token }).result;
  const { changes, activate } = review({ ...edit, token: saved.token });
  assert.equal(changes.length, 2);
  assert.match(changes[0].patch, /\+.*model: experiment/);
  assert.equal(active(store).generation, 1);
  for (const changed of [
    { edits: edits.slice(0, 1) },
    { candidate: revision },
    { comparison: "changed" },
    { generation: 0 },
  ])
    assert.equal(
      send("activateFactory", { ...activate, ...changed }).error?.code,
      "stale",
    );
  create(store, "before-switch");
  const id = randomUUID();
  const result = send("activateFactory", activate, id);
  assert.ok(result.ok, result.error?.message);
  assert.deepEqual(send("activateFactory", activate, id).result, result.result);
  assert.equal(active(store).generation, 2);
  assert.equal(load(store, "before-switch").revision, revision);
  assert.equal(load(store, "before-switch").factoryGeneration, 1);
  assert.equal(
    showFactory(store).manifest.workers.builder?.harness.model,
    "experiment",
  );
  assert.equal(
    showFactory(store, revision).manifest.workers.builder?.harness.model,
    "gpt-6.2-sol",
  );
  assert.equal(
    send("openFactoryDraft", { source: revision }).result.token,
    null,
  );
  const history = revisionHistory(store);
  assert.equal(history.history[0]?.kind, "manual");
  assert.equal(history.undo, null);
  const rollback = review({
    source: revision,
    base: activate.candidate,
    generation: 2,
    mode: "revision",
    token: null,
    edits: [],
  });
  assert.match(rollback.changes[0].patch, /\+.*model: gpt-6\.2-sol/);
  assert.ok(send("activateFactory", rollback.activate).ok);
  assert.deepEqual(active(store), { activeRevision: revision, generation: 3 });
  assert.deepEqual(
    revisionHistory(store).history.map((e) => e.kind),
    ["restore", "manual"],
  );
  assert.equal(send("activateFactory", activate).error?.code, "stale");
  assert.equal(
    send("openFactoryDraft", { source: revision }).result.files[0].content,
    yaml,
  );
});

test("first binding can include reviewed changes and no-op drafts cannot activate", (t) => {
  const { store, send, edit, review, checkout } = fixture(t, false);
  const empty = review({ ...edit, edits: [] });
  assert.equal(send("activateFactory", empty.activate).ok, false);
  const { activate } = review(edit);
  assert.ok(send("activateFactory", activate).ok);
  assert.equal(
    resolveFactory(join(checkout, ".factory")).revision,
    activate.candidate,
  );
  assert.equal(
    send("reviewFactory", {
      ...edit,
      base: activate.candidate,
      source: activate.candidate,
      generation: 1,
      edits: [],
    }).result.repository.directory,
    join(checkout, ".factory"),
  );
  assert.deepEqual(active(store), {
    activeRevision: activate.candidate,
    generation: 1,
  });
});

test("imported revisions require review and do not consume another saved draft", (t) => {
  const { store, send, edit, review, yaml, checkout, revision } = fixture(t);
  const { source, token, edits } = edit;
  assert.ok(send("saveFactoryDraft", { source, token, edits }).ok);
  const folder = join(checkout, "factory");
  cpSync(join(import.meta.dirname, "../../examples/reminders"), folder, {
    recursive: true,
  });
  writeFileSync(
    join(folder, "factory.yaml"),
    yaml.replace("Reminder fixes", "Imported version"),
  );
  const imported = importFactory(store, resolveFactory(folder));
  const { activate } = review({
    ...edit,
    mode: "revision",
    source: imported.revision,
    edits: [],
  });
  assert.equal(active(store).activeRevision, revision);
  assert.equal(send("activateFactory", { ...activate, edits }).ok, false);
  assert.ok(send("activateFactory", activate).ok);
  assert.equal(showFactory(store).manifest.name, "Imported version");
  assert.equal(
    send("openFactoryDraft", { source: imported.revision }).result.source,
    revision,
  );
  assert.deepEqual(
    send("openFactoryDraft", { source: imported.revision }).result.edits,
    edits,
  );
});

test("upgrading from schema 10 preserves existing decision history and append-only rules", (t) => {
  const { store, revision, checkout } = fixture(t);
  const db = store.db;
  db.exec(
    "DROP TABLE mcp_probes; DROP TABLE mcp_approvals; ALTER TABLE project_settings DROP COLUMN activity; ALTER TABLE project_settings DROP COLUMN parallel; ALTER TABLE occurrences DROP COLUMN pid; DROP TABLE machine_identity; DROP TABLE factory_disconnects; DROP TABLE live_events; DROP TABLE webhook_receipts; DROP TABLE event_deliveries; DROP TABLE event_intake; DROP TABLE event_grants; DROP TABLE factory_checkout; DROP TABLE runner_queue; ALTER TABLE remote_permissions DROP COLUMN manage; ALTER TABLE factory_imports DROP COLUMN starter_destination; DROP TABLE project_destinations; DROP TABLE factory_drafts; DROP TABLE revision_events;",
  );
  db.exec(
    readFileSync(
      join(import.meta.dirname, "../../src/activation/schema.sql"),
      "utf8",
    ),
  );
  db.exec("PRAGMA user_version=10");
  // Write the row as a schema 10 store did, before checkout decisions existed.
  const legacy = {
    kind: "reject",
    reason: "No evidence",
    proposal: "old",
    experiment: "trial",
    generation: 1,
    previous: revision,
    revision,
    projectId: store.projectId,
    actor: "owner",
    at: new Date().toISOString(),
  };
  const prior = { ...legacy, digest: digestOf(legacy) };
  db.prepare("INSERT INTO revision_events VALUES(?,?,?,?,?,?,?,?)").run(
    store.projectId,
    "reject",
    "old",
    1,
    revision,
    revision,
    prior.digest,
    JSON.stringify(legacy),
  );
  const updated = new Store(store.root, Date.now, checkout);
  t.after(() => updated.close());
  assert.equal(
    updated.db.prepare("PRAGMA user_version").get()?.user_version,
    31,
  );
  assert.equal(revisionHistory(updated).history[0]?.digest, prior.digest);
  assert.throws(
    () => updated.db.exec("DELETE FROM revision_events"),
    /immutable revision event/,
  );
  assert.throws(
    () => updated.db.exec("UPDATE revision_events SET generation=2"),
    /immutable revision event/,
  );
});

test("visual changes round trip through raw edits, validation and immutable activation", (t) => {
  const { store, send, edit, review, file, yaml, revision } = fixture(t);
  const input = {
    source: revision,
    token: null,
    edits: [
      {
        path: "factory.yaml",
        content:
          "# Keep me\n" + yaml.replace("Reminder fixes", "Draft factory"),
      },
    ],
  };
  const open = send("visualFactory", { ...input, changes: {}, skills: [] });
  assert.ok(open.ok, open.error?.message);
  const { form } = open.result;
  assert.equal(form.values.name, "Draft factory");
  assert.equal(form.values["0.reasoning"], "inherit");
  assert.equal(form.values["2.reasoning"], "high");
  assert.equal(form.stages[1].promptFile, "stages/implement.md");
  assert.equal(
    input.edits[0]!.content.split("\n")[form.stages[1].yamlLine - 1]?.trim(),
    "implement:",
  );
  const changes = {
    model: "next",
    reasoning: "low",
    "0.prompt": "Find the cause.\nExplain it.",
    "1.instructions": "Keep code small.",
    "1.model": "builder-v2",
    "1.reasoning": "high",
    "1.prompt": "Use a regression test.",
    "2.reasoning": "inherit",
    attempts: "4",
    threshold: "9.1",
    gate: "Review all evidence.",
    rubric: "Verify a clean delivery.",
  };
  const skills = [
    { name: "retry", worker: "builder", body: null },
    { name: "guard", worker: "reviewer", body: "Check errors." },
    { name: "retry", worker: "", body: "Shared retry rule." },
  ];
  const reply = send("visualFactory", { ...input, changes, skills });
  assert.ok(reply.ok, reply.error?.message);
  assert.ok(reply.result.form, JSON.stringify(reply.result.diagnostic));
  const { edits } = reply.result;
  const raw = (path: string) =>
    edits.find((e: { path: string }) => e.path === path)?.content;
  assert.match(raw("factory.yaml"), /# Keep me/);
  assert.match(raw("factory.yaml"), /file: stages\/implement.md/);
  assert.equal(raw("stages/implement.md"), "Use a regression test.");
  assert.ok(raw("skills/retry/SKILL.md").includes("description:"));
  assert.ok(raw("workers/builder/worker.md").includes("requiredRepos:"));
  assert.equal(raw("workers/builder/skills/retry/SKILL.md"), null);
  assert.equal(active(store).activeRevision, revision);
  const saved = send("saveFactoryDraft", { ...input, edits }).result;
  assert.deepEqual(
    send("openFactoryDraft", { source: revision }).result.edits,
    edits,
  );
  const { activate, changes: diff } = review({
    ...edit,
    edits,
    token: saved.token,
  });
  assert.ok(diff.some((e: { kind: string }) => e.kind === "Added"));
  assert.ok(diff.some((e: { kind: string }) => e.kind === "Removed"));
  const activated = send("activateFactory", activate);
  assert.ok(activated.ok, activated.error?.message);
  const { manifest: m } = showFactory(store);
  assert.equal(m.workers.foreman?.harness.model, "next");
  assert.equal(m.workers.builder?.harness.model, "builder-v2");
  assert.equal(m.workers.builder?.harness.reasoningLevel, "high");
  assert.equal(m.workers.reviewer?.harness.reasoningLevel, "low");
  assert.equal(m.workers.builder?.skills.retry, "skills/retry/SKILL.md");
  assert.equal(
    m.workers.reviewer?.skills.guard,
    "workers/reviewer/skills/guard/SKILL.md",
  );
  assert.equal(m.blueprint.stages[0]?.prompt, changes["0.prompt"]);
  assert.equal(m.settings.maxAttempts, 4);
  assert.equal(m.settings.shadowThreshold, 9.1);
  assert.equal(m.scorer?.rubric, changes.rubric);
  assert.notEqual(file("stages/implement.md"), m.blueprint.stages[1]?.prompt);
});

test("visual edits reject invalid fields, malformed files and unsafe skill changes", (t) => {
  const { send, store, revision } = fixture(t);
  const draft = {
    source: revision,
    token: null,
    edits: [],
    changes: {},
    skills: [],
  };
  for (const changes of [
    { unknown: "bad" },
    { "1.instructions": "" },
    { "2.reasoning": "magic" },
    { attempts: "abc" },
  ])
    assert.equal(send("visualFactory", { ...draft, changes }).ok, false);
  for (const worker of ["", "builder", "../scope"])
    assert.equal(
      send("visualFactory", {
        ...draft,
        skills: [{ name: "../../other", worker, body: "test" }],
      }).ok,
      false,
    );
  for (const path of [
    "workers/nope/skills/demo/SKILL.md",
    "skills/../SKILL.md",
    "skills/demo/other.md",
    "workers/reviewer/worker.md",
  ])
    assert.equal(
      send("saveFactoryDraft", {
        source: revision,
        token: null,
        edits: [{ path, content: path.endsWith("worker.md") ? null : "bad" }],
      }).ok,
      false,
    );
  assert.equal(
    send("visualFactory", { ...draft, changes: { attempts: "0" } }).result
      .diagnostic.field,
    "/x-herdr/maxAttempts",
  );
  assert.equal(
    send("visualFactory", {
      ...draft,
      edits: [{ path: "factory.yaml", content: "broken: [" }],
    }).result.diagnostic.file,
    "factory.yaml",
  );
  assert.equal(active(store).generation, 1);
});

test("visual defaults support shorthand, absent controls and clearing a worker override", (t) => {
  const { send, revision, yaml, file } = fixture(t);
  const content = yaml.replace(
    /workerDefaults:[\s\S]*?blueprint:/,
    "workerDefaults: {model: gpt-5}\nblueprint:",
  );
  const path = "workers/builder/worker.md";
  const worker = file(path).replace(
    "workerRole: implement",
    "workerRole: implement\nmodel: custom",
  );
  const input = {
    source: revision,
    token: null,
    skills: [],
    edits: [
      { path: "factory.yaml", content },
      { path, content: worker },
    ],
  };
  const first = send("visualFactory", {
    ...input,
    changes: {
      reasoning: "medium",
      attempts: "5",
      sampling: "32",
      "1.reasoning": "inherit",
      "1.model": "",
    },
  });
  assert.ok(first.ok, first.error?.message);
  assert.ok(first.result.form, JSON.stringify(first.result.diagnostic));
  const { values } = first.result.form;
  assert.equal(values.attempts, "5");
  assert.equal(values.sampling, "32");
  assert.equal(values["1.model"], "");
  assert.equal(values["1.reasoning"], "inherit");
  assert.equal(values.reasoning, "medium");
  const second = send("visualFactory", {
    ...input,
    edits: first.result.edits,
    changes: { "1.reasoning": "off" },
  });
  assert.equal(second.result.form.values["1.reasoning"], "off");
});

test("an empty worker model keeps the Codex default until inheritance is requested", (t) => {
  const { send, revision, file } = fixture(t);
  const path = "workers/builder/worker.md";
  const content = file(path).replace(
    "workerRole: implement",
    'workerRole: implement\nharness: {model: ""}',
  );
  const input = {
    source: revision,
    token: null,
    skills: [],
    edits: [{ path, content }],
  };
  const first = send("visualFactory", {
    ...input,
    changes: { "1.reasoning": "high" },
  });
  assert.equal(first.result.form.values["1.fallback"], "codex");
  const next = send("visualFactory", {
    ...input,
    edits: first.result.edits,
    changes: { "1.fallback": "inherit" },
  });
  assert.equal(next.result.form.values["1.fallback"], "inherit");
  assert.equal(next.result.form.values["1.reasoning"], "high");
  assert.doesNotMatch(next.result.edits[0].content, /model:/);
});

test("review returns the resolved candidate models without changing the active settings", (t) => {
  const { send, store, edit, revision, yaml, file } = fixture(t);
  const path = "workers/builder/worker.md";
  const edits = [
    {
      path: "factory.yaml",
      content: yaml
        .replace("model: gpt-6.2-sol", "model: future")
        .replace("reasoningLevel: medium", "reasoningLevel: low"),
    },
    {
      path,
      content: file(path).replace(
        "workerRole: implement",
        "workerRole: implement\nharness: {model: custom}",
      ),
    },
  ];
  const review = send("reviewFactory", { ...edit, edits });
  assert.ok(review.ok, review.error?.message);
  assert.equal(review.result.modelPlan.stages[0].model, "future");
  assert.deepEqual(review.result.modelPlan.stages[1], {
    worker: "builder",
    model: "custom",
    reasoning: "low",
  });
  assert.equal(
    review.result.modelPlan.scorer.model,
    showFactory(store).manifest.scorer?.model,
  );
  assert.equal(showFactory(store).revision, revision);
  assert.equal(
    showFactory(store).manifest.workers.builder?.harness.model,
    "gpt-6.2-sol",
  );
});

test("automatic saves keep invalid visual input across reopen, then convert it into reviewable files", (t) => {
  const { store, send, edit, revision, review } = fixture(t);
  const open = () => send("openFactoryDraft", { source: revision }).result;
  assert.equal(open().form.values["0.model"], "");
  const visual = {
    index: 1,
    changes: { "1.instructions": "", "1.model": "new-model" },
    skills: [
      {
        fresh: true,
        name: "new-rule",
        worker: "builder",
        body: "Check the regression.",
      },
    ],
  };
  const input = { source: revision, edits: [], token: null, visual };
  const id = randomUUID();
  const first = send("autosaveFactory", input, id);
  assert.ok(first.ok, first.error?.message);
  assert.match(first.result.diagnostic.message, /empty/);
  assert.deepEqual(send("autosaveFactory", input, id).result, first.result);
  const pending = open();
  assert.deepEqual(pending.edits, []);
  assert.deepEqual(pending.unfinished.changes, visual.changes);
  assert.deepEqual(pending.unfinished.skills, visual.skills);
  assert.equal(pending.unfinished.index, 1);
  assert.equal(send("autosaveFactory", input).error?.code, "stale");
  const next = send("autosaveFactory", {
    ...input,
    token: pending.token,
    visual: {
      ...visual,
      changes: { ...visual.changes, "1.instructions": "Focus on retries." },
    },
  });
  assert.ok(next.ok, next.error?.message);
  assert.equal(next.result.diagnostic, undefined);
  const saved = open();
  assert.equal(saved.unfinished, undefined);
  assert.equal(saved.form.values["1.instructions"], "Focus on retries.");
  assert.equal(saved.form.values["1.model"], "new-model");
  assert.ok(
    saved.edits.some(
      (e: { path: string }) =>
        e.path === "workers/builder/skills/new-rule/SKILL.md",
    ),
  );
  assert.equal(active(store).generation, 1);
  const { activate } = review({
    ...edit,
    edits: saved.edits,
    token: saved.token,
  });
  assert.ok(send("activateFactory", activate).ok);
  assert.equal(active(store).generation, 2);
});

test("automatic YAML saves report a line, preserve text, and remove a reverted draft", (t) => {
  const { send, revision, store } = fixture(t);
  const input = {
    source: revision,
    token: null,
    edits: [{ path: "factory.yaml", content: "name: [" }],
    visual: null,
  };
  const saved = send("autosaveFactory", input);
  assert.ok(saved.ok, saved.error?.message);
  assert.ok(saved.result.diagnostic.line >= 1);
  const reopened = send("openFactoryDraft", { source: revision }).result;
  assert.equal(reopened.diagnostic.file, "factory.yaml");
  assert.deepEqual(reopened.edits, input.edits);
  const reset = send("autosaveFactory", {
    ...input,
    token: reopened.token,
    edits: [],
  });
  assert.equal(reset.result.token, null);
  assert.equal(
    send("openFactoryDraft", { source: revision }).result.token,
    null,
  );
  assert.equal(active(store).activeRevision, revision);
});

test("autosave rejects unknown form controls and protects duplicate skill names", (t) => {
  const { send, revision } = fixture(t);
  const input = { source: revision, token: null, edits: [] };
  const save = (changes: object, skills: object[] = []) =>
    send("autosaveFactory", {
      ...input,
      visual: { index: 1, changes, skills },
    });
  assert.equal(save({ unknown: "field" }).ok, false);
  assert.equal(
    save({}, [{ name: "missing", worker: "builder", body: "oops" }]).ok,
    false,
  );
  const issue = save({}, [
    { fresh: true, name: "retry", worker: "builder", body: "oops" },
  ]);
  assert.match(issue.result.diagnostic.message, /distinct/);
  assert.deepEqual(
    send("openFactoryDraft", { source: revision }).result.edits,
    [],
  );
});

test("workflow edits preserve shared workers, assign a specialist and round trip through activation", (t) => {
  const { send, review, revision, store, edit } = fixture(t);
  const draft = {
    source: revision,
    token: null,
    edits: [] as { path: string; content: string }[],
  };
  const change = (workflow: object, changes = {}, skills: object[] = []) => {
    const reply = send("visualFactory", {
      ...draft,
      workflow,
      changes,
      skills,
    });
    assert.ok(reply.ok, reply.error?.message);
    assert.ok(reply.result.form, JSON.stringify(reply.result.diagnostic));
    draft.edits = reply.result.edits;
    return reply.result.form;
  };
  const insert = {
    kind: "insert",
    stage: "implement",
    worker: "foreman",
    name: "verify",
    prompt: "Compare the test output with the patch.",
  };
  const shared = change(insert, { "0.instructions": "Check evidence." });
  assert.deepEqual(
    shared.stages.map((s: { kind: string }) => s.kind),
    ["scope", "build", "analysis", "review"],
  );
  assert.equal(shared.values["2.instructions"], "Check evidence.");
  assert.equal(shared.values["2.prompt"], insert.prompt);
  assert.equal(shared.routes[0].stage, "implement");
  const definition = {
    kind: "create",
    stage: "verify",
    name: "verifier",
    instructions: "Identify missing evidence.",
    model: "custom",
    reasoning: "high",
    fallback: "inherit",
  };
  for (const workflow of [
    insert,
    { ...insert, name: "../bad" },
    { kind: "moveAfter", name: "implement", stage: "verify" },
    { kind: "moveAfter", name: "verify", stage: "review" },
    { kind: "moveAfter", name: "verify", stage: "verify" },
    { ...definition, name: "../bad" },
    { ...definition, name: "builder" },
    { ...definition, stage: "scope" },
    { kind: "remove", stage: "implement" },
    {
      kind: "insert",
      stage: "review",
      name: "bad",
      worker: "builder",
      prompt: "skip",
    },
  ]) {
    assert.equal(
      send("visualFactory", { ...draft, workflow, changes: {}, skills: [] }).ok,
      false,
    );
  }
  const assigned = change(definition);
  assert.equal(assigned.stages[2].worker, "verifier");
  assert.equal(assigned.values["2.instructions"], definition.instructions);
  assert.equal(assigned.values["2.model"], "custom");
  assert.equal(assigned.values["2.reasoning"], "high");
  assert.equal(assigned.values["0.instructions"], "Check evidence.");
  const reassign = change(
    { kind: "assign", stage: "verify", worker: "foreman" },
    {},
    [
      {
        worker: "verifier",
        name: "retry",
        fresh: true,
        body: "Use retained evidence.",
      },
    ],
  );
  assert.equal(reassign.stages[2].worker, "foreman");
  assert.ok(
    reassign.workers.some((w: { name: string }) => w.name === "verifier"),
  );
  change({ kind: "assign", stage: "verify", worker: "verifier" });
  change({
    kind: "insert",
    name: "plan",
    stage: "scope",
    worker: "foreman",
    prompt: "Outline the changes.",
  });
  const token = send("autosaveFactory", {
    ...draft,
    visual: {
      index: 6,
      changes: { gate: "Inspect all evidence." },
      skills: [],
    },
  }).result.token;
  assert.ok(token);
  const saved = send("openFactoryDraft", { source: revision }).result;
  assert.equal(saved.form.stages[2].kind, "build");
  assert.equal(saved.form.values.gate, "Inspect all evidence.");
  assert.equal(saved.form.stages[3].worker, "verifier");
  assert.equal(showFactory(store).revision, revision);
  const { activate } = review({ ...edit, edits: saved.edits, token });
  const result = send("activateFactory", activate);
  assert.ok(result.ok, result.error?.message);
  const active = showFactory(store);
  assert.equal(active.manifest.blueprint.stages.length, 5);
  assert.equal(
    active.manifest.workers.verifier?.skills.retry,
    "workers/verifier/skills/retry/SKILL.md",
  );
  const removed = send("visualFactory", {
    source: active.revision,
    token: null,
    edits: [],
    changes: {},
    skills: [],
    workflow: { kind: "remove", stage: "verify" },
  }).result;
  assert.equal(removed.form.stages.length, 4);
  assert.equal(removed.form.stages[3].name, "review");
  assert.match(removed.edits[0].content, /to: review/);
});

test("unassigned workers keep independent settings and deletion must reassign every stage", (t) => {
  const { send, revision } = fixture(t);
  const apply = (
    edits: unknown[],
    workflow?: object,
    changes = {},
    skills: unknown[] = [],
  ) =>
    send("visualFactory", {
      source: revision,
      token: null,
      edits,
      changes,
      skills,
      workflow,
    });
  const create = apply([], {
    kind: "newWorker",
    name: "patcher",
    role: "implement",
    model: "",
    reasoning: "inherit",
    fallback: "inherit",
    instructions: "Patch the task.",
  });
  assert.equal(create.ok, true, JSON.stringify(create.error));
  const { form, edits } = create.result;
  assert.equal(form.stages[1].worker, "builder");
  assert.deepEqual(
    edits.map((e: { path: string }) => e.path),
    ["workers/patcher/worker.md"],
  );
  const updated = apply(
    edits,
    undefined,
    {
      "worker.patcher.instructions": "Updated",
      "1.outputs": "A checked patch",
    },
    [{ worker: "patcher", name: "notes", fresh: true, body: "Inspect." }],
  ).result;
  assert.equal(updated.form.values["worker.patcher.instructions"], "Updated");
  assert.equal(updated.form.values["1.outputs"], "A checked patch");
  const remove = { kind: "deleteWorker", name: "builder" };
  assert.equal(apply(updated.edits, remove).ok, false);
  assert.equal(
    apply(updated.edits, { ...remove, name: "foreman", worker: "patcher" }).ok,
    false,
  );
  assert.ok(
    apply(updated.edits, { ...remove, worker: "reviewer" }).result.diagnostic,
  );
  const switched = apply(updated.edits, {
    ...remove,
    worker: "patcher",
  }).result;
  assert.equal(switched.form.stages[1].worker, "patcher");
  assert.equal(switched.form.values["1.instructions"], "Updated");
  assert.ok(
    switched.edits.some(
      (e: { path: string; content: string | null }) =>
        e.path === "workers/builder/worker.md" && e.content === null,
    ),
  );
  const deleted = apply(updated.edits, {
    kind: "deleteWorker",
    name: "patcher",
  }).result;
  assert.ok(
    deleted.edits.every((e: { path: string }) => !e.path.includes("patcher")),
  );
});

test("automation create, rename and deletion only publish reviewed files, never schedules", (t) => {
  const { send, store, checkout, edit, review } = fixture(t);
  const path = "automations/nightly/automation.md";
  const renamed = "automations/weekday/automation.md";
  const content =
    "---\r\ndisplayName: Nightly review\r\nenabled: true\r\ntriggers:\r\n  - provider: custom\r\n    event: deploy.failed\r\n    filter: {branch: main}\r\n---\r\n\r\nReview the last deployment.\r\n";
  const publish = (edits: { path: string; content: string | null }[]) => {
    const { activeRevision: source, generation } = active(store);
    const saved = send("autosaveFactory", {
      source,
      token: null,
      edits,
      visual: null,
    });
    assert.ok(saved.ok, saved.error?.message);
    const opened = send("openFactoryDraft", { source });
    assert.deepEqual(opened.result.edits, edits);
    const { changes, activate } = review({
      ...edit,
      base: source,
      generation,
      source,
      edits,
      token: saved.result.token,
    });
    assert.equal(changes.length, edits.length);
    const result = send("activateFactory", activate);
    assert.ok(result.ok, result.error?.message);
    for (const table of ["schedules", "occurrences", "deliveries"])
      assert.equal(store.db.prepare("SELECT 1 FROM " + table).get(), undefined);
  };
  for (const bad of [
    "automations/../automation.md",
    "automations/a/b/automation.md",
    "automations/a/other.md",
  ])
    assert.equal(
      send("saveFactoryDraft", {
        source: edit.source,
        token: null,
        edits: [{ path: bad, content }],
      }).ok,
      false,
    );
  publish([{ path, content }]);
  assert.equal(readFileSync(join(checkout, ".factory", path), "utf8"), content);
  assert.equal(showFactory(store).manifest.automations?.[0]?.name, "nightly");
  publish([
    { path, content: null },
    { path: renamed, content },
  ]);
  assert.equal(showFactory(store).manifest.automations?.[0]?.name, "weekday");
  assert.throws(() => readFileSync(join(checkout, ".factory", path)), /ENOENT/);
  publish([{ path: renamed, content: null }]);
  assert.equal(showFactory(store).manifest.automations, undefined);
  assert.throws(
    () => readFileSync(join(checkout, ".factory", renamed)),
    /ENOENT/,
  );
});
