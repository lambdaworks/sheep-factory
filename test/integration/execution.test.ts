import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { mkdirSync, readFileSync, writeFileSync, symlinkSync } from "node:fs";
import { join, dirname } from "node:path";
import { workspace } from "../support/checkout.ts";
import { localCore } from "../support/core.ts";
import { seed, demoTask } from "../../src/delivery/demo.ts";
import { git } from "../../src/delivery/git.ts";
import { create, drive } from "../../src/delivery/engine.ts";
import { readObject } from "../../src/storage/artifacts.ts";
import { verifyEvidence } from "../../src/delivery/records.ts";
import { assess, runnerIssue } from "../../src/delivery/policy.ts";
import { resolveFactory } from "../../src/factory/resolve.ts";
import { importFactory, ready } from "../../src/factory/revisions.ts";
import { visualFactory } from "../../src/factory/visual.ts";
import { preflight } from "../../src/panel/preflight.ts";
import { snapshot } from "../../src/panel/snapshot.ts";

const hook = (path: string, options = "") =>
  "{format: cursor, repository: {owner: example, name: reminders}, path: " +
  path +
  options +
  "}";
const allow = "exit 0";
const deny = 'echo \'{"permission":"deny","user_message":"Protected file"}\'';
const hooksFile = (command: string, options = {}, event = "preToolUse") =>
  JSON.stringify({ version: 1, hooks: { [event]: [{ command, ...options }] } });
const mac = { skip: process.platform !== "darwin" };
function fixture(t: TestContext) {
  const { root, open } = workspace(t);
  const project = join(root, "project");
  seed(project, { factory: true });
  const store = open(project);
  const tree = join(project, ".factory");
  const read = (file: string) => readFileSync(join(tree, file), "utf8");
  function put(file: string, text: string) {
    const dest = join(tree, file);
    mkdirSync(dirname(dest), { recursive: true });
    writeFileSync(dest, text);
  }
  const yaml = read("factory.yaml");
  function worker(name: string, line: string) {
    const file = "workers/" + name + "/worker.md";
    put(file, read(file).replace("---\n", "---\n" + line + "\n"));
  }
  function bind() {
    git(project, "add", ".");
    git(project, "commit", "-qm", "Pin execution policy");
    const resolved = resolveFactory(tree);
    importFactory(store, resolved, true);
    return { ...resolved, base: git(project, "rev-parse", "HEAD") };
  }
  return {
    tree,
    project,
    put,
    read,
    worker,
    yaml,
    store,
    bind,
    ...localCore(),
  };
}

test("runner requirements are pinned and valid unavailable profiles block before claiming", (t) => {
  const { tree, project, put, worker, yaml, store, bind, core, terminals } =
    fixture(t);
  put(
    "runners/host.yaml",
    "platform: {os: macos, linux: {dockerImage: alpine}}",
  );
  assert.throws(() => resolveFactory(tree));
  put("runners/host.yaml", "platform: {os: macos}");
  put(
    "runners/container.yaml",
    "platform: {linux: {dockerImage: alpine, registryCredentialSecretName: REGISTRY_KEY}}\nsetupCommands: [do-not-execute]",
  );
  put(
    "factory.yaml",
    yaml.replace("workerDefaults:", "workerDefaults:\n  runner: host"),
  );
  worker("reviewer", "runner: container");
  const { manifest, revision, base } = bind();
  assert.equal(ready(store, revision), true);
  const policy = manifest.execution!;
  assert.equal(policy.workers.builder!.runner, "host");
  assert.equal(policy.workers.reviewer!.runner, "container");
  assert.doesNotMatch(JSON.stringify(policy), /REGISTRY_KEY|do-not-execute/);
  const host = policy.runners.find((r) => r.name === "host")!;
  assert.equal(runnerIssue(host, "darwin"), undefined);
  assert.equal(runnerIssue({ ...host, os: "linux" }, "linux"), "container");
  assert.equal(runnerIssue({ ...host, version: "26" }, "darwin"), "version");
  assert.equal(
    runnerIssue({ ...host, arch: "aarch64" }, "darwin", "x86_64"),
    "architecture",
  );
  assert.equal(runnerIssue({ ...host, computerUse: true }, "darwin"), "gui");
  assert.equal(runnerIssue({ ...host, vcpus: 2 }, "darwin"), "shape");
  assert.equal(
    assess(manifest, project, base).find((c) => c.worker === "reviewer")?.issue,
    "setup",
  );
  assert.deepEqual(
    assess(manifest, project, base, ["builder"]).map((c) => c.worker),
    ["builder"],
  );
  const draft = {
    source: revision,
    edits: [],
    skills: [],
    changes: {},
    token: null,
  };
  const form = visualFactory(store, draft).form!;
  const prefix = form.workers.find((w) => w.name === "reviewer")!.prefix;
  const result = visualFactory(store, {
    ...draft,
    changes: { [prefix + "runner"]: "" },
  });
  assert.equal(result.form?.execution?.workers.reviewer?.runner, "host");
  assert.doesNotMatch(
    JSON.stringify(result.edits),
    /REGISTRY_KEY|do-not-execute/,
  );
  const input = {
    runId: "run",
    expectedVersion: 0,
    task: demoTask,
    taskType: "Bug fix",
    base,
    revision,
    generation: 1,
    adapter: "demo",
  };
  const before = git(project, "worktree", "list");
  assert.throws(
    () => preflight(store, core, input),
    /Setup commands|native macOS/,
  );
  assert.throws(() => create(store, "run"), /Setup commands|native macOS/);
  assert.equal(git(project, "worktree", "list"), before);
  assert.equal(terminals.size, 0);
});

test(
  "mandatory factory denial stops a whole patch after worker hooks, using the committed base",
  mac,
  (t) => {
    const { project, put, worker, yaml, store, bind, core } = fixture(t);
    put(
      "factory.yaml",
      yaml.replace(
        "workerDefaults:",
        "hooks: [" +
          hook("protect", ", strict: true") +
          "]\nworkerDefaults:\n  hooks: [" +
          hook("audit") +
          "]",
      ),
    );
    worker("reviewer", "hooks: []");
    worker("builder", "hooks: [" + hook("builder-log") + "]");
    for (const dir of ["builder-log", "audit", "protect"])
      put(
        "../" + dir + "/hooks.json",
        hooksFile(dir === "protect" ? deny : allow, { matcher: "Write" }),
      );
    const { manifest } = bind();
    const workers = manifest.execution!.workers;
    assert.deepEqual(
      workers.foreman!.hooks.map((h) => h.origin),
      ["defaults", "factory"],
    );
    assert.deepEqual(
      workers.reviewer!.hooks.map((h) => h.origin),
      ["factory"],
    );
    assert.deepEqual(
      workers.builder!.hooks.map((h) => h.origin),
      ["worker", "factory"],
    );
    create(store, "denied");
    put("../protect/hooks.json", hooksFile(allow));
    const r = drive(store, core, "denied");
    assert.equal(r.state, "inspection", r.reason);
    assert.equal(r.candidate, undefined);
    assert.equal(git(r.work, "status", "--porcelain"), "");
    assert.deepEqual(
      [...new Set(r.policyEvents?.map((e) => e.origin + " " + e.outcome))],
      ["worker allowed", "factory denied"],
    );
    assert.match(
      r.reason!,
      /Write denied|Proposed write denied.*Protected file/,
    );
    assert.equal(r.policyEvents?.at(-1)?.blocked, true);
    assert.deepEqual(
      snapshot(store, "denied").detail?.policyEvents,
      r.policyEvents,
    );
    assert.equal(git(project, "rev-parse", "HEAD"), r.base);
  },
);

test(
  "untrusted, missing, linked and deferred hook sources fail closed",
  mac,
  (t) => {
    const { tree, project, put, yaml, store, bind } = fixture(t);
    put("factory.yaml", yaml + "\nhooks: [{format: cursor, path: /tmp}]");
    assert.throws(() => resolveFactory(tree), /attached repository/);
    const source =
      yaml + "\nhooks: [" + hook("rules", ", allowDeferred: true") + "]";
    put(
      "factory.yaml",
      source.replace("name: reminders", "name: reminders\n    deferred: true"),
    );
    assert.throws(() => resolveFactory(tree), /non-deferred/);
    put(
      "factory.yaml",
      source.replace("format: cursor", "format: sheep-paths-v1"),
    );
    assert.throws(() => resolveFactory(tree), /format: cursor/);
    put("factory.yaml", source);
    const { manifest, base } = bind();
    assert.equal(assess(manifest, project, base)[0]?.issue, "missing");
    assert.equal(
      assess(manifest, project, base)[0]?.hookPath,
      "rules/hooks.json",
    );
    const retired = structuredClone(manifest);
    for (const w of Object.values(retired.execution!.workers))
      for (const h of w.hooks) Object.assign(h, { format: "sheep-paths-v1" });
    assert.equal(assess(retired, project, base)[0]?.issue, "format");
    mkdirSync(join(project, "rules"));
    symlinkSync("../reminders.mjs", join(project, "rules/hooks.json"));
    git(project, "add", "rules");
    git(project, "commit", "-qm", "Link");
    assert.throws(() => create(store, "linked"), /hooks.json/);
  },
);

for (const action of ["allow", "ask", "deny-ask"]) {
  test(
    "hook " + action + " retains evidence without private values",
    mac,
    (t) => {
      const previous = process.env.SHEEP_TEST_REGISTRY_KEY;
      process.env.SHEEP_TEST_REGISTRY_KEY = "private-value-for-test";
      t.after(() => {
        if (previous === undefined) delete process.env.SHEEP_TEST_REGISTRY_KEY;
        else process.env.SHEEP_TEST_REGISTRY_KEY = previous;
      });
      const { put, yaml, store, bind, core } = fixture(t);
      put(
        "runners/unused.yaml",
        "platform: {linux: {dockerImage: alpine, registryCredentialSecretName: SHEEP_TEST_REGISTRY_KEY}}",
      );
      put(
        "factory.yaml",
        yaml +
          "\nhooks: [" +
          hook("rules", action === "ask" ? ", onAsk: fail_run" : "") +
          "]",
      );
      put(
        "../rules/hooks.json",
        hooksFile(
          action === "allow" ? "env" : 'echo \'{"permission":"ask"}\'',
        ).replace('"env"', '"env >&2"'),
      );
      if (process.platform === "darwin") {
        put(
          "runners/host.yaml",
          "platform: {os: macos, arch: " +
            (process.arch === "arm64" ? "aarch64" : "x86_64") +
            "}",
        );
        put(
          "workers/builder/worker.md",
          "---\nrunner: host\nworkerRole: implement\n---\nPropose a minimal patch.",
        );
      }
      const { manifest } = bind();
      create(store, "policy");
      const r = drive(store, core, "policy");
      assert.equal(
        r.state,
        action === "ask"
          ? "failed"
          : action === "allow"
            ? "await_owner"
            : "inspection",
        r.reason,
      );
      assert.ok(r.evidence.policy);
      assert.equal(
        r.policyEvents?.[0]?.outcome,
        action === "allow" ? "allowed" : "unanswered",
      );
      for (const digest of [
        ...manifest.files.map((f) => f.digest),
        ...Object.values(r.evidence),
      ])
        assert.doesNotMatch(
          readObject(store.root, digest).toString(),
          /private-value-for-test/,
        );
      assert.doesNotMatch(JSON.stringify(r), /private-value-for-test/);
      if (action === "allow") {
        verifyEvidence(store, r);
        r.policyEvents![0]!.origin = "worker";
        assert.throws(() => verifyEvidence(store, r), /Changed hook evidence/);
      }
    },
  );
}

test("a conditional worker constrains normal delivery but an independent report uses only its own runner", (t) => {
  const { store, put, yaml, bind, project, core } = fixture(t);
  put("runners/windows.yaml", "platform: {os: windows}");
  put("workers/auditor/worker.md", "---\nrunner: windows\n---\nAudit changes.");
  put(
    "workers/reporter/worker.md",
    "---\nworkerRole: custom\n---\nSummarize changes.",
  );
  put(
    "factory.yaml",
    yaml.replace(
      "      to: implement",
      `      to:
        - {stage: audit, when: Audit needed}
        - {stage: implement, when: Otherwise}
    audit:
      worker: auditor
      prompt: Inspect the problem.
      to: implement`,
    ),
  );
  const { manifest, base, revision } = bind();
  assert.equal(
    assess(manifest, project, base).find((row) => row.worker === "auditor")
      ?.issue,
    "windows",
  );
  assert.throws(() => create(store, "normal"), /auditor/);
  create(store, "direct", demoTask, undefined, {
    base,
    revision,
    taskType: "Report",
    target: { worker: "reporter" },
  });
  const r = drive(store, core, "direct");
  assert.equal(r.state, "reported", r.reason);
});

test(
  "unsupported hook files and a total load timeout block even non-strict sources",
  mac,
  (t) => {
    const { put, yaml, bind, project } = fixture(t);
    put("factory.yaml", yaml + "\nhooks: [" + hook("rules") + "]");
    for (const [text, issue] of [
      ["{", "hook"],
      [hooksFile(allow, { extra: true }), "hook"],
      [hooksFile(allow, { matcher: "(" }), "hook"],
      [hooksFile(allow, { timeout: 61 }), "hook"],
      [hooksFile(allow, {}, "beforeShellExecution"), "event"],
      [hooksFile(allow, { type: "prompt", prompt: "Safe?" }), "event"],
    ] as const) {
      put("../rules/hooks.json", text);
      const { manifest, base } = bind();
      assert.equal(assess(manifest, project, base)[0]?.issue, issue, text);
    }
    put("../rules/hooks.json", hooksFile(allow));
    const { manifest, base } = bind();
    assert.equal(assess(manifest, project, base)[0]?.issue, undefined);
    let clock = 0;
    t.mock.method(performance, "now", () => (clock += 3000));
    assert.equal(assess(manifest, project, base)[0]?.issue, "timeout");
  },
);
