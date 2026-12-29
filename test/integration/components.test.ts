import { factoryCommand } from "../../src/factory/cli.ts";
import { parse, stringify } from "yaml";
import { checkFile } from "../../mod/check.js";
import { mutate } from "../../src/panel/bridge.ts";
import { taskScorerFile } from "../../src/factory/scorers.ts";
import { visualFactory } from "../../src/factory/visual.ts";
import type { Components } from "../../src/factory/shared-source.ts";
import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { join, dirname } from "node:path";
import {
  mkdirSync,
  readFileSync,
  writeFileSync,
  renameSync,
  symlinkSync,
  existsSync,
} from "node:fs";
import { workspace } from "../support/checkout.ts";
import { seed } from "../../src/delivery/demo.ts";
import { git } from "../../src/delivery/git.ts";
import { resolveFactory, inspectFactory } from "../../src/factory/resolve.ts";
import { openEditor } from "../../src/factory/autosave.ts";
import {
  active,
  importFactory,
  showFactory,
  ready,
} from "../../src/factory/revisions.ts";
import { reviewFactory, activateFactory } from "../../src/activation/manual.ts";
import { transaction } from "../../src/storage/database.ts";
import { automationPlans } from "../../src/machine/automation-schedules.ts";
import { repositoryStatus } from "../../src/factory/repository.ts";
import { snapshot } from "../../src/panel/snapshot.ts";

const worker = "workers/builder/worker.md";
const automation = "automations/nightly/automation.md";
const select = "imports/tools.yml";
const descriptor =
  "source: acme/components@main\npath: library\nbundles: [delivery]\n";
const baseWorker =
  "---\nworkerRole: implement\nharness: {type: codex, model: gpt-5, reasoningLevel: high}\n---\nPrefer small patches. {{additional_instructions}}\n";
function fixture(t: TestContext) {
  const { root, open } = workspace(t);
  const project = join(root, "project"),
    tree = join(project, ".factory"),
    repo = join(root, "shared");
  seed(project, { factory: true });
  const store = open(project);
  mkdirSync(repo);
  git(repo, "init", "-qb", "main");
  const put = (base: string) => (file: string, text: string) => {
    const dest = join(base, file);
    mkdirSync(dirname(dest), { recursive: true });
    writeFileSync(dest, text);
  };
  const local = put(tree),
    shared = put(join(repo, "library"));
  const read = (path: string) => readFileSync(join(tree, path), "utf8");
  const commit = () => {
    git(repo, "add", ".");
    git(repo, "commit", "-qm", "Shared components");
    return git(repo, "rev-parse", "HEAD");
  };
  const repositories = { "github:acme/components": repo };
  const resolve = () => resolveFactory(tree, { repositories });
  local(select, descriptor);
  local(
    worker,
    "---\nextends: tools/builder\nharness: {reasoningLevel: medium}\n---\nFollow the local conventions.\n",
  );
  shared(
    "warp-factory-component-exports.yaml",
    "schemaVersion: '0.2.0'\nbundles: {delivery: {workers: [builder], automations: [nightly]}}",
  );
  shared(worker, baseWorker);
  shared(
    automation,
    "---\ntriggers: [{provider: custom, event: build.ready}]\n---\nCheck the release.\n",
  );
  const first = commit();
  return {
    root,
    project,
    store,
    repo,
    tree,
    commit,
    shared,
    local,
    resolve,
    read,
    first,
    repositories,
  };
}
test("Git imports preserve local overrides, scheduled definitions and offline revisions", (t) => {
  const { store, repo, tree, resolve, read, first, local } = fixture(t);
  local(
    "automations/daily/automation.md",
    "---\nextends: tools/nightly\nenabled: false\n---\nLocal review.\n",
  );
  const input = resolve();
  const { revision, manifest: m } = input;
  assert.equal(m.components?.pins[0]?.commit, first);
  assert.equal(
    m.workers.builder?.body,
    "Prefer small patches. Follow the local conventions.",
  );
  assert.equal(m.workers.builder?.harness.reasoningLevel, "medium");
  assert.equal(m.workers["tools/builder"], undefined);
  assert.deepEqual(
    m.automations?.map((a) => [a.name, a.enabled, a.triggers[0]!.event]),
    [["daily", false, "build.ready"]],
  );
  assert.ok(!JSON.stringify(m).includes(repo));
  importFactory(store, input, true);
  renameSync(repo, repo + "-offline");
  assert.ok(ready(store, revision));
  assert.equal(repositoryStatus(store, revision)?.revision, revision);
  const editor = openEditor(store, { source: revision });
  assert.equal(
    (editor.form?.components as Components)?.origins.find(
      (o) => o.file === worker,
    )?.parents[0],
    "workers/tools/builder",
  );
  assert.equal(
    editor.form?.values["1.instructions"],
    "Follow the local conventions.",
  );
  assert.equal(
    editor.files.find((f: { path: string }) => f.path === worker)?.content,
    read(worker),
  );
  assert.ok(!existsSync(join(tree, "workers/@tools")));
  assert.equal([...automationPlans(store)][0]?.a.enabled, false);
  assert.equal(snapshot(store).graph?.ready, true);
});

test("shared scorers resolve with scoped targets and stay read-only", (t) => {
  const { store, local, shared, commit, resolve, read } = fixture(t);
  const scorer = "scorers/patch/scorer.md";
  shared(
    "warp-factory-component-exports.yaml",
    "schemaVersion: '0.2.0'\nbundles: {delivery: {workers: [builder], automations: [nightly], scorers: [patch]}}",
  );
  shared(
    scorer,
    read("scorers/delivery/scorer.md")
      .replace("Delivery efficiency", "Patch checks")
      .replace("scopeMode: task", "workers: [builder]"),
  );
  commit();
  assert.throws(resolve, /worker/i);
  local(
    "factory.yaml",
    read("factory.yaml").replaceAll("worker: builder", "worker: tools/builder"),
  );
  const input = resolve();
  const { manifest, revision } = input;
  importFactory(store, input, true);
  assert.deepEqual(
    manifest.scorers?.map((s) => [s.name, s.target?.names]),
    [
      ["Delivery efficiency", undefined],
      ["Patch checks", ["tools/builder"]],
    ],
  );
  assert.equal(taskScorerFile(manifest), "scorers/delivery/scorer.md");
  assert.equal(ready(store, revision), true);
});

test("moving branches surface a review diff without changing disk or the active pin", (t) => {
  const { store, resolve, shared, commit, repo, tree, read } = fixture(t);
  const initial = resolve();
  importFactory(store, initial, true);
  const original = read(worker);
  const base = initial.revision;
  git(repo, "tag", "main");
  shared(worker, baseWorker.replace("small", "tiny"));
  const sha = commit();
  const next = resolve();
  assert.equal(next.manifest.components?.pins[0]?.commit, sha);
  importFactory(store, next);
  assert.equal(active(store).activeRevision, base);
  assert.equal(repositoryStatus(store, base)?.revision, base);
  const request = {
    mode: "revision",
    base,
    source: next.revision,
    edits: [],
    token: null,
    generation: 1,
  };
  const review = reviewFactory(store, request);
  assert.ok("candidate" in review && review.candidate === next.revision);
  assert.ok(review.changes.some((c) => c.patch.includes(sha)));
  assert.ok(review.changes.some((c) => c.patch.includes("Prefer tiny")));
  assert.ok(
    "repository" in review &&
      (review.repository as { writes: number }).writes === 0,
  );
  renameSync(repo, repo + "-offline");
  const confirm = {
    ...request,
    candidate: next.revision,
    comparison: review.comparison,
  };
  assert.throws(
    () =>
      transaction(store.db, () =>
        activateFactory(store, { ...confirm, comparison: "wrong" }, "wrong"),
      ),
    /review|changed/i,
  );
  transaction(store.db, () => activateFactory(store, confirm, "switch"));
  assert.equal(read(worker), original);
  assert.ok(!existsSync(join(tree, "automations/@tools")));
  assert.equal(active(store).activeRevision, next.revision);
  assert.match(
    showFactory(store, base).manifest.workers.builder!.body,
    /small/,
  );
  assert.equal([...automationPlans(store)][0]?.a.name, "tools/nightly");
  assert.equal(
    showFactory(store).manifest.automations?.[0]?.file,
    "automations/@tools/nightly/automation.md",
  );
});

test("aliases and hosted components cannot resolve through another grant", (t) => {
  const { resolve, local, tree } = fixture(t);
  assert.equal(
    inspectFactory(tree).manifest.diagnostics?.[0]?.code,
    "unresolved",
  );
  local(worker, "---\nextends: warp/acme/builder@v1\n---\n");
  assert.throws(resolve, /Hosted/);
  local("imports/team.yaml", descriptor);
  assert.throws(resolve, /alias/);
  renameSync(join(tree, "imports/team.yaml"), join(tree, "imports/tools.yaml"));
  assert.throws(resolve, /alias/);
});

test("source path and export failures never drop a selected automation", (t) => {
  const { tree, resolve, local, shared, commit, repo } = fixture(t);
  assert.throws(
    () => resolveFactory(tree, { repositories: { "github:acme/other": repo } }),
    /approval/,
  );
  local(select, descriptor.replace("library", "../library"));
  assert.throws(resolve);
  local(select, descriptor.replace("delivery", "missing"));
  assert.throws(resolve, /bundle/);
  local(select, descriptor + "automations: {include: [missing]}");
  assert.throws(resolve, /matched missing/);
  shared("settings/a.yaml", "extends: b");
  shared("settings/b.yaml", "extends: a");
  commit();
  local(select, descriptor + "settings: {include: [a]}");
  assert.throws(resolve, /Cyclic/);
  symlinkSync("builder", join(repo, "library/workers/linked"));
  commit();
  local(select, descriptor + "workers: {include: [linked]}");
  assert.throws(resolve, /matched linked/);
  local(select, descriptor);
  shared(
    "workers/builder/skills/extra/SKILL.md",
    "---\nname: extra\n---\nExtra.",
  );
  commit();
  assert.throws(resolve, /standalone shared skills/);
});

test("materializes direct overrides, inherited runners and standalone skills from selectors", (t) => {
  const { resolve, local, shared, commit, store, repo } = fixture(t);
  shared("runners/mac.yaml", "platform: {os: macos, arch: aarch64}");
  shared(worker, baseWorker.replace("workerRole:", "runner: mac\nworkerRole:"));
  shared("skills/lint/SKILL.md", "---\nname: lint\n---\nReview the code.");
  shared("workers/spare/worker.md", baseWorker);
  shared(
    "skills/unused/SKILL.md",
    "---\nname: unused\n---\nOther instructions.",
  );
  commit();
  local(
    select,
    "source: {owner: acme, repo: components}\npath: library\nworkers: {include: ['*', spare], exclude: [spare]}\nautomations: {include: [nightly]}\nskills: {include: [lint]}\nrunners: {include: [mac]}",
  );
  local("workers/@tools/builder/worker.md", "---\n---\nAlso run tests.\n");
  const file = "automations/@tools/nightly/automation.md",
    yaml = "---\nenabled: false\n---\n";
  local(file, yaml);
  assert.deepEqual(checkFile(file, yaml), []);
  const input = resolve(),
    m = input.manifest;
  assert.equal(
    m.workers["tools/builder"]?.body,
    "Prefer small patches. Also run tests.",
  );
  assert.equal(m.workers["tools/spare"], undefined);
  assert.ok(
    !m.components!.pins[0]!.files.some(
      (f) => f.path.includes("unused") || f.path.includes("spare"),
    ),
  );
  assert.equal(m.execution?.workers.builder?.runner, "tools/mac");
  assert.equal(m.execution?.runners[0]?.name, "tools/mac");
  assert.equal(m.automations?.[0]?.enabled, false);
  assert.equal(m.automations?.[0]?.triggers[0]?.event, "build.ready");
  assert.equal(m.workers.builder?.skills.lint, "skills/lint/SKILL.md");
  importFactory(store, input, true);
  renameSync(repo, repo + "-offline");
  assert.equal(
    repositoryStatus(store, input.revision)?.revision,
    input.revision,
  );
});

test("worker edits change only the local prompt and permissions are checked after expansion", (t) => {
  const { resolve, shared, commit, store, local } = fixture(t);
  shared(
    worker,
    baseWorker.replace("workerRole:", "secrets: [TOKEN]\nworkerRole:"),
  );
  commit();
  assert.throws(resolve, /Secrets reach MCP servers only/);
  local(worker, "---\nextends: tools/builder\nsecrets: []\n---\nBe precise.");
  const input = resolve();
  importFactory(store, input, true);
  const result = visualFactory(store, {
    source: input.revision,
    token: null,
    edits: [],
    changes: { "1.instructions": "Test twice." },
    skills: [],
  });
  assert.ok(result.form);
  assert.deepEqual(
    result.edits?.map((e) => e.path),
    [worker],
  );
  assert.match(result.edits![0]!.content!, /extends: tools\/builder/);
  assert.doesNotMatch(result.edits![0]!.content!, /Prefer small/);
  assert.equal(
    result.form.workers.find((w) => w.name === "builder")?.shared?.body,
    "Prefer small patches. Test twice.",
  );
});

test("unavailable pinned bytes prevent reuse even when the original branch is accessible", (t) => {
  const { resolve, store } = fixture(t);
  const input = resolve();
  importFactory(store, input, true);
  const digest = input.manifest.components!.pins[0]!.files.find(
    (f) => f.path === worker,
  )!.digest;
  const file = join(store.root, "objects", digest);
  renameSync(file, file + "-away");
  assert.equal(ready(store, input.revision), false);
  assert.throws(() => showFactory(store), /evidence is missing/);
});

test("Desktop previews an added source, detects movement, and writes only reviewed local files", (t) => {
  const { store, tree, resolve, repositories, shared, commit, read } =
    fixture(t);
  const base = importFactory(store, resolve(), true).revision;
  const addition = {
    alias: "extra",
    yaml: "source: acme/components@main\npath: library\nautomations: {include: [nightly]}",
  };
  const fields = {
    directory: tree,
    addition,
    projectId: store.projectId,
    version: 1,
  };
  const send = (
    command: string,
    requestId: string,
    extra: Record<string, unknown> = {},
  ) =>
    mutate(store, {} as Parameters<typeof mutate>[1], {
      command,
      requestId,
      ...fields,
      ...extra,
    }) as {
      revision: string;
      executable: boolean;
      sources: { alias: string }[];
    };
  const denied = send("previewImport", "denied");
  assert.equal(denied.executable, false);
  assert.deepEqual(
    denied.sources.map((s) => s.alias),
    ["extra", "tools"],
  );
  const first = send("previewImport", "preview", { repositories });
  assert.ok(first.executable);
  assert.ok(!existsSync(join(tree, "imports/extra.yaml")));
  shared(worker, baseWorker.replace("small", "tiny"));
  commit();
  assert.throws(
    () => send("import", "stale", { repositories, revision: first.revision }),
    /factory changed/,
  );
  const { revision } = send("previewImport", "preview2", { repositories });
  send("import", "add", { repositories, revision });
  assert.equal(active(store).activeRevision, base);
  const request = {
    mode: "revision",
    base,
    source: revision,
    token: null,
    edits: [],
    generation: 1,
  };
  const review = reviewFactory(store, request);
  assert.ok("candidate" in review);
  transaction(store.db, () =>
    activateFactory(
      store,
      { ...request, candidate: revision, comparison: review.comparison },
      "activate",
    ),
  );
  assert.equal(read("imports/extra.yaml"), addition.yaml);
  assert.equal(showFactory(store).manifest.automations?.length, 2);
  assert.ok(!existsSync(join(tree, "automations/@extra")));
});

test("shared defaults and an inline blueprint use the normal effective graph checks", (t) => {
  const { store, tree, repo, shared, local, commit, read, resolve } =
    fixture(t);
  const root = parse(read("factory.yaml"));
  const graph = root.blueprint;
  graph.stages.implement.prompt = "Fix the issue.";
  for (const name of ["foreman", "reviewer"]) {
    const path = "workers/" + name + "/worker.md";
    shared(path, read(path));
    renameSync(join(tree, path), join(repo, "old-" + name));
  }
  shared(
    "settings/baseline.yaml",
    stringify({ workerDefaults: root.workerDefaults }),
  );
  delete root.workerDefaults;
  root.extends = "tools/baseline";
  root.blueprint = {
    extends: "tools/delivery",
    staffing: { implement: "builder" },
  };
  local("factory.yaml", stringify(root));
  local(
    select,
    descriptor +
      "workers: {include: [foreman, reviewer]}\nsettings: {include: [baseline]}\nblueprints: {include: [delivery]}\n",
  );
  shared("blueprints/delivery.yaml", stringify(graph));
  commit();
  const input = resolve();
  assert.equal(input.manifest.blueprint.stages[1]?.worker, "builder");
  assert.equal(input.manifest.blueprint.stages[0]?.worker, "tools/foreman");
  assert.equal(
    input.manifest.workers["tools/foreman"]?.harness.model,
    "gpt-6.2-sol",
  );
  importFactory(store, input, true);
  assert.ok(openEditor(store, { source: input.revision }).form);
  assert.ok(snapshot(store).graph?.ready);
  graph.stages.scope.to = "missing";
  shared("blueprints/delivery.yaml", stringify(graph));
  commit();
  assert.throws(resolve);
});

test("CLI refresh reviews an immutable new pin even if only the commit changed", (t) => {
  const { tree, repo, store, shared, commit, first } = fixture(t);
  const source = "github:acme/components=" + repo;
  const result = factoryCommand(store.root, [
    "import",
    tree,
    "--source",
    source,
    "--bind",
  ]);
  assert.ok(result && "revision" in result);
  const base = active(store).activeRevision;
  shared("notes.md", "Only an unrelated file changed.");
  const next = commit();
  const review = factoryCommand(store.root, ["refresh", "--source", source]);
  assert.ok(review && "changes" in review && review.changes?.length === 1);
  assert.ok(
    review.changes[0]?.patch.includes(first) &&
      review.changes[0].patch.includes(next),
  );
  assert.equal(active(store).activeRevision, base);
});

test("initial review shows the selected commit before activation and never copies the shared tree", (t) => {
  const { resolve, tree, store, first, repo } = fixture(t);
  const source = importFactory(store, resolve()).revision;
  renameSync(repo, repo + "-offline");
  const input = {
    mode: "edit",
    base: null,
    source,
    edits: [],
    generation: 0,
    token: null,
  };
  const result = reviewFactory(store, input);
  assert.ok(
    "candidate" in result &&
      result.changes.some((c) => c.patch.includes(first)),
  );
  transaction(store.db, () =>
    activateFactory(
      store,
      { ...input, candidate: result.candidate, comparison: result.comparison },
      "setup",
    ),
  );
  assert.equal(active(store).activeRevision, source);
  assert.ok(!existsSync(join(tree, "automations/@tools")));
});
