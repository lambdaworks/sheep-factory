import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import {
  mkdirSync,
  cpSync,
  writeFileSync,
  readFileSync,
  readdirSync,
  symlinkSync,
  rmSync,
} from "node:fs";
import { join, dirname } from "node:path";
import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { workspace } from "../support/checkout.ts";
import { localCore } from "../support/core.ts";
import { seed } from "../../src/delivery/demo.ts";
import {
  compatibility,
  inspectFactory,
  resolveFactory,
} from "../../src/factory/resolve.ts";
import {
  active,
  bindFactory,
  importFactory,
  ready,
  showFactory,
  showSnapshot,
} from "../../src/factory/revisions.ts";
import {
  FactoryError,
  schemaFiles,
  upstream,
} from "../../src/factory/source.ts";
import { openEditor, autosave } from "../../src/factory/autosave.ts";
import { reviewFactory } from "../../src/activation/manual.ts";
import { mutate } from "../../src/panel/bridge.ts";
import { snapshot } from "../../src/panel/snapshot.ts";

import { hash } from "../../src/digest.ts";
import { canonical } from "../../src/factory/profile.ts";
import { Store } from "../../src/storage/store.ts";

const automation = "automations/daily/automation.md";
const cron =
  "---\nenabled: false\ntriggers:\n  - provider: schedule\n    event: cron_fired\n    schedule: {cron: '0 2 * * 1-5'}\n---\nReview recent changes.\n";
function fixture(t: TestContext) {
  const { root, open } = workspace(t);
  const tree = join(root, "tree"),
    project = join(root, "project");
  cpSync("examples/reminders", tree, { recursive: true });
  function put(file: string, text: string) {
    mkdirSync(dirname(join(tree, file)), { recursive: true });
    writeFileSync(join(tree, file), text);
  }
  const read = (file: string) => readFileSync(join(tree, file), "utf8");
  const inspect = () => inspectFactory(tree);
  const check = () => compatibility(inspect().manifest);
  return { tree, root, put, read, inspect, check, project, open };
}

test("the selected bundle covers every vendored schema and leaves the previous snapshot readable", (t) => {
  const { tree, root, put, read } = fixture(t);
  const files = schemaFiles();
  for (const file of readdirSync("vendor/open-factory/0.2.0/schemas"))
    assert.ok(files.has(file));
  assert.equal(upstream.commit, "131a6e04ef01c287967a0470a55a9cf48b05b907");
  put(
    "factory.yaml",
    read("factory.yaml").replace("model: gpt-6.2-sol", "model: gpt-5"),
  );
  const current = resolveFactory(tree);
  const manifest = {
    ...current.manifest,
    upstream: {
      version: "0.2.0",
      commit: "b1eb020dfc8de1c475c6bfdc8d2a9b6274370785",
      bundle:
        "60f6189f2daa5dcf75b06da497ef6437e039bce89afd5e33091d93f285863ba2",
    },
  };
  const revision = hash(canonical(manifest));
  // Recorded with the old binary. This assertion detects any change to its bytes.
  assert.equal(
    revision,
    "8dfac6d86c81f32c52f27f18496effd1e7fe7a8404722d5cd947e0bb69a0799c",
  );
  const home = join(root, "state");
  const store = new Store(home, Date.now, root);
  // Reproduce an existing binding from before the upstream schema update.
  importFactory(store, { ...current, manifest, revision });
  store.db
    .prepare("INSERT INTO factory_bindings VALUES(?,?,1,?)")
    .run(store.projectId, revision, new Date().toISOString());
  store.db
    .prepare(
      "INSERT INTO factory_checkout(project_id,folder,saved) VALUES(?,?,?)",
    )
    .run(store.projectId, "tree", revision);
  store.close();
  const again = new Store(home, Date.now, root);
  t.after(() => again.close());
  importFactory(again, current);
  assert.notEqual(revision, current.revision);
  assert.equal(
    showFactory(again).manifest.upstream.commit,
    manifest.upstream.commit,
  );
  assert.equal(ready(again, revision), true);
  assert.equal(active(again).generation, 1);
});

test("resource discovery preserves original bytes without admitting a partial execution plan", (t) => {
  const { root, put, inspect, tree } = fixture(t);
  const original = inspect();
  const resources = {
    "warp-factory-component-exports.yaml": "schemaVersion: 0.2.0\n",
    "settings/local.yaml": "workerDefaults: {model: custom}\n",
    [automation]: cron.replaceAll("\n", "\r\n"),
    "runners/linux.yaml": "platform: {linux: {dockerImage: ubuntu}}\n",
    "webhooks/alerts.yaml": "secretName: ALERT\n",
    "stages/spare.md": "Unused prompt.\n",
    "skills/retry/notes.md": "Extra instructions.\n",
    "benchmarks/smoke/suite.yaml":
      "name: Smoke\nscopeMode: task\ntasks: [small]\n",
    "benchmarks/smoke/tasks/small.yaml":
      "title: Small\nprompt: Fix\nsuccessCriteria: Pass\n",
  };
  for (const [path, content] of Object.entries(resources)) put(path, content);
  put("personal.txt", "outside factory");
  const result = inspect(),
    status = compatibility(result.manifest);
  assert.ok(status.valid);
  assert.equal(status.executable, false);
  assert.ok(status.diagnostics.every((d) => d.code === "unsupported"));
  assert.ok(!("adapters" in result.manifest));
  assert.notEqual(original.revision, result.revision);
  for (const [path, content] of Object.entries(resources))
    assert.equal(
      result.manifest.files.find((f) => f.path === path)?.digest,
      hash(Buffer.from(content)),
    );
  assert.ok(!result.source.files.has("personal.txt"));
  const store = new Store(join(root, "state"));
  t.after(() => store.close());
  const { revision } = importFactory(store, result);
  assert.equal(ready(store, revision), false);
  assert.throws(() => bindFactory(store, revision), FactoryError);
  assert.throws(() => showFactory(store, revision), FactoryError);
  assert.throws(() => importFactory(store, result, true), FactoryError);
  assert.equal(active(store).activeRevision, null);
  assert.equal(
    showSnapshot(store, revision).manifest.sourceDigest,
    result.manifest.sourceDigest,
  );
  rmSync(tree, { recursive: true });
  const draft = openEditor(store, { source: revision });
  assert.equal(
    draft.files.find((f: { path: string }) => f.path === automation)?.content,
    resources[automation],
  );
  const edit = {
    source: revision,
    token: null,
    edits: [{ path: automation, content: cron + "More detail.\n" }],
  };
  const saved = autosave(store, { ...edit, visual: null });
  assert.ok(saved.token);
  assert.equal(
    openEditor(store, { source: revision }).edits[0].content,
    edit.edits[0]!.content,
  );
  const reviewed = reviewFactory(store, {
    ...edit,
    token: saved.token,
    mode: "edit",
    generation: 0,
    base: null,
  });
  assert.equal(reviewed.diagnostic?.code, "unsupported");
  assert.equal(active(store).activeRevision, null);
});

test("unresolved selections have their own identity and fail validation offline", (t) => {
  const { tree, inspect, put, root } = fixture(t);
  const before = inspect();
  const path = "imports/shared.yml";
  put(
    path,
    "source: acme/components@stable\nautomations: {include: [nightly]}\n",
  );
  const next = inspect();
  assert.notEqual(next.manifest.sourceDigest, before.manifest.sourceDigest);
  const status = compatibility(next.manifest);
  assert.equal(status.valid, false);
  assert.equal(status.diagnostics[0]?.file, path);
  assert.equal(status.diagnostics[0]?.code, "unresolved");
  assert.throws(() => resolveFactory(tree), /Shared components/);
  const run = spawnSync(
    process.execPath,
    ["src/cli.ts", "factory", "validate", tree],
    {
      encoding: "utf8",
      env: {
        ...process.env,
        PATH: "",
        SHEEP_FACTORY_HOME: join(root, "state"),
      },
    },
  );
  assert.equal(run.status, 1);
  assert.deepEqual(JSON.parse(run.stdout).diagnostics, status.diagnostics);
  put("imports/shared.yaml", "source: example/another\n");
  assert.equal(
    compatibility(inspect().manifest).diagnostics[0]?.code,
    "invalid",
  );
});

test("schema, semantic and compatibility checks precede execution", (t) => {
  const { put, read, check } = fixture(t);
  const yaml = read("factory.yaml");
  put(automation, cron);
  assert.deepEqual(check().diagnostics, []);
  assert.equal(check().executable, true);
  put(
    automation,
    cron.replace("enabled: false", "enabled: false\nenabled: true"),
  );
  assert.equal(check().diagnostics[0]?.code, "invalid");
  put(automation, cron.replace("enabled: false", "stage: missing"));
  assert.equal(check().diagnostics[0]?.field, "/stage");
  put(automation, cron.replace("enabled: false", "worker: missing"));
  assert.equal(check().diagnostics[0]?.field, "/worker");
  put(automation, cron);
  put("factory.yaml", yaml.replace("to: review", "to: absent"));
  assert.equal(check().diagnostics[0]?.code, "invalid");
  put("factory.yaml", yaml.replace("0.2.0", "9.0.0"));
  assert.equal(check().valid, false);
  assert.equal(check().diagnostics[0]?.field, "/schemaVersion");
});

test("new worker defaults inherit per worker and warn on the deprecated alias", (t) => {
  const { tree, read, put, check } = fixture(t);
  const yaml = read("factory.yaml");
  put("factory.yaml", yaml.replace("workerDefaults:", "agentDefaults:"));
  assert.equal(check().diagnostics[0]?.code, "warning");
  assert.equal(
    resolveFactory(tree).manifest.workers.builder?.harness.model,
    "gpt-6.2-sol",
  );
  put(
    "factory.yaml",
    yaml.replace(
      /workerDefaults:[\s\S]+?x-herdr:/,
      "workerDefaults: {}\nx-herdr:",
    ),
  );
  assert.equal(check().valid, false);
  for (const name of ["builder", "foreman", "reviewer"]) {
    const file = "workers/" + name + "/worker.md";
    put(
      file,
      "---\nworkerRole: " +
        ({ builder: "implement", reviewer: "review" }[name] ?? "foreman") +
        "\nmodel: custom\n---\nAct.\n",
    );
  }
  assert.equal(
    resolveFactory(tree).manifest.workers.reviewer?.harness.model,
    "custom",
  );
});

test("a disabled automation reaches preview, Source and CLI without scheduling work", (t) => {
  const { tree, root, project, open, put } = fixture(t);
  put(automation, cron);
  const cli = (...args: string[]) =>
    spawnSync(process.execPath, ["src/cli.ts", "factory", ...args], {
      encoding: "utf8",
      env: { ...process.env, PATH: "", SHEEP_FACTORY_HOME: join(root, "cli") },
    });
  const validation = cli("validate", tree);
  assert.equal(validation.status, 0);
  const result = JSON.parse(validation.stdout);
  assert.ok(result.valid && result.executable);
  const snapshotOnly = cli("import", tree);
  assert.equal(snapshotOnly.status, 0);
  assert.equal(JSON.parse(snapshotOnly.stdout).revision, result.revision);
  assert.equal(JSON.parse(cli("status").stdout).activeRevision, null);
  seed(project);
  const store = open(project),
    { core } = localCore();
  const send = (command: string, extra: object = {}) =>
    mutate(store, core, {
      version: 1,
      command,
      projectId: store.projectId,
      requestId: randomUUID(),
      directory: tree,
      ...extra,
    });
  const preview = send("previewImport");
  assert.ok(preview && "diagnostics" in preview);
  assert.deepEqual(preview.diagnostics, result.diagnostics);
  send("import", { revision: result.revision });
  const view = snapshot(store, undefined, result.revision, false);
  assert.equal(view.graph?.ready, true);
  assert.ok(view.graph?.sources.includes(automation));
  assert.equal(
    showFactory(store, result.revision).manifest.automations?.[0]?.enabled,
    false,
  );
  assert.equal(store.db.prepare("SELECT 1 FROM schedules").get(), undefined);
  assert.equal(view.runs.length, 0);
});

test("discovery refuses nested links in definitions and auxiliary resources", (t) => {
  const { tree, inspect, put } = fixture(t);
  put(automation, cron);
  symlinkSync(
    join(tree, "factory.yaml"),
    join(tree, "automations/daily/alias.md"),
  );
  assert.throws(inspect, /symbolic link/);
});

test("missing local references are invalid even when the resource has no adapter", (t) => {
  const { read, put, check } = fixture(t);
  const file = "workers/builder/worker.md";
  put(
    file,
    read(file).replace(
      "workerRole: implement",
      "workerRole: implement\nrunner: local",
    ),
  );
  assert.equal(check().diagnostics[0]?.code, "invalid");
  put("runners/local.yaml", "platform: {os: macos}");
  assert.equal(check().executable, true);
  put(
    "webhooks/sample.yaml",
    "secretName: KEY\ndeliveryIdHeader: Authorization",
  );
  assert.equal(check().diagnostics[0]?.field, "/deliveryIdHeader");
});

test("a misnamed definition is reported without changing the revision", (t) => {
  const { tree, put, inspect, open, project } = fixture(t);
  const before = inspect().revision;
  put("webhooks/alerts.yml", "secretName: ALERT");
  put("automations/check.md", "Check.");
  put("workers/README.md", "Notes.");
  put("webhooks/data.json", "{}");
  const { revision, manifest, source } = inspect();
  assert.equal(revision, before);
  assert.deepEqual(manifest.diagnostics ?? [], []);
  const status = compatibility(manifest, source);
  assert.equal(status.executable, true);
  assert.deepEqual(
    status.diagnostics.map((d) => [d.file, d.code]),
    [
      ["automations/check.md", "warning"],
      ["webhooks/alerts.yml", "warning"],
    ],
  );
  assert.match(status.diagnostics[1]!.message, /webhooks\/<name>\.yaml/);

  seed(project, { factory: true });
  const store = open(project);
  importFactory(store, resolveFactory(join(project, ".factory")), true);
  mkdirSync(join(project, ".factory/webhooks"));
  writeFileSync(join(project, ".factory/webhooks/alerts.yml"), "x: 1");
  const { repository } = snapshot(store);
  assert.deepEqual(repository?.skipped, ["webhooks/alerts.yml"]);
  assert.deepEqual(repository?.changed, []);
});

test("the portable graph and scorer rules apply before the local delivery profile", (t) => {
  const { put, read, check } = fixture(t);
  const yaml = read("factory.yaml");
  put(
    "factory.yaml",
    yaml.replace(
      "to: review",
      "to: [{stage: review, when: ready}, {stage: end, when: skipped}]",
    ),
  );
  assert.equal(check().valid, true);
  assert.equal(check().executable, false);
  const second = read("scorers/delivery/scorer.md").replace(
    "scopeMode: task",
    "stages: [review]",
  );
  put("scorers/second/scorer.md", second);
  assert.equal(check().diagnostics[0]?.field, "/name");
  put(
    "scorers/second/scorer.md",
    second
      .replace("Delivery efficiency", "Other")
      .replace("[review]", "[missing]"),
  );
  assert.equal(check().diagnostics[0]?.field, "/stages/0");
  put("factory.yaml", yaml);
  put(
    "scorers/second/scorer.md",
    second.replace("Delivery efficiency", "Other"),
  );
  assert.equal(check().valid, true);
  assert.equal(check().diagnostics[0]?.code, "unsupported");
  assert.equal(check().diagnostics[0]?.field, "/stages/0");
});

test("automation target, overrides, filters and schedule identity are resolved without dispatch", (t) => {
  const { put, tree, check } = fixture(t);
  const event =
    "  - provider: custom\n    event: deployment.failed\n    filter: {team: infra, count: 2}\n";
  put(
    automation,
    cron
      .replace("enabled: false", "displayName: Daily")
      .replace("\n---\nReview", "\n" + event + "---\nReview"),
  );
  const manifest = resolveFactory(tree).manifest;
  const a = manifest.automations![0]!;
  assert.equal(a.name, "daily");
  assert.equal(a.displayName, "Daily");
  assert.equal(a.enabled, true);
  assert.ok("worker" in a);
  assert.equal(a.worker, "foreman");
  assert.equal(a.harness?.reasoningLevel, "medium");
  assert.equal(a.prompt, "Review recent changes.");
  assert.deepEqual(a.triggers[1]?.filter, { team: "infra", count: 2 });
  assert.equal(manifest.diagnostics?.length ?? 0, 0);
  const repo = "requiredRepos: [{owner: example, name: reminders}]";

  put(
    automation,
    cron.replace(
      "enabled: false",
      "worker: builder\nharness: {model: test-model}\n" + repo,
    ),
  );
  const override = resolveFactory(tree).manifest.automations![0]!;
  assert.ok("worker" in override);
  assert.equal(override.worker, "builder");
  assert.equal(override.harness?.model, "test-model");
  assert.equal(override.harness?.reasoningLevel, "medium");
  assert.equal(override.requiredRepos?.length, 1);
  put(automation, cron.replace("enabled: false", "stage: review"));
  const staged = resolveFactory(tree).manifest.automations![0]!;
  assert.ok("stage" in staged);
  assert.equal(staged.stage, "review");
  for (const bad of [
    cron.replace("enabled: false", "worker: builder\nstage: review"),
    cron.replace("enabled: false", "stage: review\nsecrets: []"),
    cron.replace("enabled: false", "stage: review\nmodel: gpt-5"),
    cron.replace("enabled: false", "worker: missing"),
    cron.replace("provider: schedule", "provider: linear"),
    cron.replace(/schedule: .+/, "schedule: {}"),
    cron.replace("cron_fired", "not_cron"),
    cron.replace("triggers:", "triggers: []\nignored:"),
    cron.replace(/triggers:[\s\S]*?---/, "---"),
    cron.replace(
      "\n---\nReview",
      "\n  - provider: schedule\n    event: cron_fired\n    schedule: {cron: '@daily'}\n---\nReview",
    ),
  ]) {
    put(automation, bad);
    assert.equal(check().diagnostics[0]?.code, "invalid", bad);
  }
  put(automation, "---\nextends: shared/nightly\n---\nReview.\n");
  assert.equal(check().diagnostics[0]?.code, "unresolved");
});

test("several scorers resolve exclusive targets and their own defaults", (t) => {
  const { put, read, check, tree } = fixture(t);
  const original = resolveFactory(tree);
  const yaml = read("factory.yaml"),
    source = read("scorers/delivery/scorer.md");
  const scorer = (name: string, target: string, model = "model: judge") =>
    put(
      "scorers/" + name.toLowerCase() + "/scorer.md",
      source
        .replace("Delivery efficiency", name)
        .replace("scopeMode: task", target)
        .replace("model: herdr-checks-v1", model),
    );
  scorer("Build", "stages: [implement]", "model: herdr-checks-v1");
  scorer("People", "workers: [foreman, reviewer]", "");
  assert.equal(check().diagnostics[0]?.field, "/model");
  put(
    "factory.yaml",
    yaml.replace(
      "x-herdr:",
      "scorerDefaults: {model: default-judge}\nx-herdr:",
    ),
  );
  const { manifest } = resolveFactory(tree);
  assert.equal(manifest.scorer?.version, original.manifest.scorer?.version);
  assert.equal("scorers" in original.manifest, false);
  assert.deepEqual(
    manifest.scorers?.map((s) => [s.name, s.model, s.target]),
    [
      ["Build", "herdr-checks-v1", { kind: "stage", names: ["implement"] }],
      ["Delivery efficiency", "herdr-checks-v1", undefined],
      [
        "People",
        "default-judge",
        { kind: "worker", names: ["foreman", "reviewer"] },
      ],
    ],
  );
  assert.equal(
    new Set(manifest.scorers?.map((s) => s.version)).size,
    manifest.scorers?.length,
  );
  const cases: [string, string, string, string][] = [
    ["stages: [missing]", "model: judge", "/stages/0", "invalid"],
    ["workers: [missing]", "model: judge", "/workers/0", "invalid"],
    ["workers: [shared/judge]", "model: judge", "/workers/0", "unresolved"],
    ["stages: [implement]\nworkers: [builder]", "model: judge", "/", "invalid"],
    ["stages: []", "model: judge", "/stages", "invalid"],
    ["stages: [review]", "model: herdr-checks-v1", "/stages/0", "unsupported"],
    [
      "scopeMode: task",
      "model: judge\nrunner: team/gpu",
      "/runner",
      "unresolved",
    ],
    ["scopeMode: task", "model: 'router:team/fast'", "/model", "unresolved"],
  ];
  for (const [target, model, field, code] of cases) {
    scorer("People", target, model);
    const issue = check().diagnostics.find((d) =>
      d.file.startsWith("scorers/people"),
    );
    assert.equal(issue?.code, code, target);
    if (field !== "/") assert.equal(issue?.field, field, target);
    assert.equal(check().executable, false);
  }
});
