import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { execFileSync, spawnSync } from "node:child_process";
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { DatabaseSync } from "node:sqlite";
import { resolveFactory } from "../../src/factory/resolve.ts";
import {
  active,
  bindFactory,
  factoryStatus,
  importFactory,
  showFactory,
} from "../../src/factory/revisions.ts";
import { FactoryError } from "../../src/factory/source.ts";
import { modeline, writeSchemas } from "../../src/factory/schemas.ts";
import { checkRegistry } from "../../src/factory/profile.ts";
import { Ajv2020 } from "ajv/dist/2020.js";
import { parse } from "yaml";
import { Store } from "../../src/storage/store.ts";
import { backup, restore, cleanup } from "../../src/storage/database.ts";

const example = "examples/reminders",
  root = "factory.yaml",
  builder = "workers/builder/worker.md";
function setup(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), "import-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const tree = join(dir, "factory");
  cpSync(example, tree, { recursive: true });
  const home = join(dir, "store");
  const edit = (file: string, before: string, after: string) => {
    const path = join(tree, file),
      text = readFileSync(path, "utf8");
    assert.ok(text.includes(before));
    writeFileSync(path, text.replace(before, after));
  };
  return { dir, tree, edit, home };
}

test("offline example resolves the same manifest in two directories", (t) => {
  const { tree, edit } = setup(t);
  const a = resolveFactory(tree),
    b = resolveFactory(example);
  assert.equal(a.revision, b.revision);
  const { manifest: m } = a;
  assert.equal(
    m.workers.builder?.skills.retry,
    "workers/builder/skills/retry/SKILL.md",
  );
  assert.equal(m.workers.foreman?.skills.retry, "skills/retry/SKILL.md");
  assert.equal(m.workers.reviewer?.harness.model, "gpt-6.2-sol");
  assert.equal(m.workers.reviewer?.harness.reasoningLevel, "high");
  assert.deepEqual(
    m.blueprint.stages.map((s) => s.mode),
    ["inline", "child", "child"],
  );
  assert.deepEqual(m.blueprint.stages[2]!.to, [
    { stage: "implement", when: "The owner requested rework." },
    { stage: "end", when: "The owner accepted or discarded the patch." },
  ]);
  assert.equal(m.repository.codeForge, "github");
  assert.equal(m.settings.checks[0]?.id, "node-test");
  assert.deepEqual(m.scorerDefaults, {});
  edit(
    root,
    "x-herdr:",
    "x-team: { note: example }\nscorerDefaults: {model: another}\nx-herdr:",
  );
  edit(
    builder,
    "workerRole: implement",
    "workerRole: implement\nharness: {type: null, reasoningLevel: null}",
  );
  const next = resolveFactory(tree);
  assert.notEqual(next.revision, a.revision);
  assert.equal(next.manifest.workers.builder?.harness.reasoningLevel, null);
  assert.equal(next.manifest.workers.builder?.harness.model, "gpt-6.2-sol");
  assert.equal(next.manifest.scorerDefaults.model, "another");
});

const negative = [
  [
    "missing foreman",
    "workers/foreman/worker.md",
    "workerRole: foreman",
    "workerRole: custom",
  ],
  ["two foremen", builder, "workerRole: implement", "workerRole: foreman"],
  [
    "spawn rule",
    builder,
    "workerRole: implement",
    "workerRole: implement\nspawnableBy: []",
  ],
  ["unreachable end", root, "- stage: end", "- stage: review"],
  ["unknown edge", root, "to: review", "to: absent"],
  ["missing worker", root, "worker: reviewer", "worker: missing"],
  ["missing prompt", root, "stages/implement.md", "stages/absent.md"],
  ["escaping prompt", root, "stages/implement.md", "../outside.md"],
  ["absolute prompt", root, "stages/implement.md", "/etc/hosts"],
  ["undeclared repository", builder, "owner: example", "owner: another"],
  ["invalid skill name", "skills/retry/SKILL.md", "name: retry", "name: other"],
  ["duplicate keys", root, "name: Reminder fixes", "name: one\nname: two"],
  [
    "unknown schema field",
    root,
    "name: Reminder fixes",
    "name: Reminder fixes\nunsafe: true",
  ],
  [
    "model with harness",
    root,
    "workerDefaults:",
    "workerDefaults:\n  model: other",
  ],
  ["bad frontmatter", builder, "---", "missing"],
  ["reserved stage", root, "    scope:", "    end:"],
  ["bypass review", root, "to: review", "to: end", "unsupported"],
  [
    "conditional owner gate",
    root,
    "disposition:",
    "disposition:\n          when: optional",
    "unsupported",
  ],
  [
    "hook",
    root,
    "workerDefaults:",
    "hooks: [{format: cursor, path: /hooks}]\nworkerDefaults:",
    "unsupported",
  ],
  [
    "deny network",
    root,
    "workerDefaults:",
    "networkPolicy: {}\nworkerDefaults:",
    "unsupported",
  ],
  [
    "worker network",
    builder,
    "workerRole: implement",
    "workerRole: implement\nnetworkPolicy: {}",
    "unsupported",
  ],
  [
    "runner",
    builder,
    "workerRole: implement",
    "workerRole: implement\nrunner: linux",
    "invalid",
  ],
  ["unknown harness", root, "type: codex", "type: different", "unsupported"],
  [
    "unknown controls",
    root,
    "maxAttempts: 3",
    "maxAttempts: 3\n  autoMerge: true",
    "unsupported",
  ],
  [
    "untrusted check",
    root,
    "[node-test]",
    "[run-arbitrary-script]",
    "unsupported",
  ],
  ["old schema", root, "0.2.0", "0.1", "unsupported"],
] as const;

for (const [title, file, before, after, code = "invalid"] of negative)
  test("reject " + title, (t) => {
    const { tree, edit } = setup(t);
    edit(file, before, after);
    assert.throws(
      () => resolveFactory(tree),
      (e: unknown) => {
        assert.ok(e instanceof FactoryError, String(e));
        assert.equal(e.diagnostic.code, code, e.message);
        assert.ok(
          e.diagnostic.file && e.diagnostic.field && e.diagnostic.message,
        );
        return true;
      },
    );
  });

test("reject symlinks and auxiliary skill programs but allow empty resource directories", (t) => {
  const { tree, dir } = setup(t);
  const path = join(tree, "stages");
  rmSync(path, { recursive: true });
  symlinkSync(dir, path);
  assert.throws(() => resolveFactory(tree), /symbolic link/);
  unlinkSync(path);
  mkdirSync(path);
  cpSync(join(example, "stages"), path, { recursive: true });
  for (const name of ["automations", "runners", "webhooks"]) {
    mkdirSync(join(tree, name));
    assert.doesNotThrow(() => resolveFactory(tree));
    rmSync(join(tree, name), { recursive: true });
  }
  writeFileSync(join(tree, "skills/retry/example.sh"), "");
  assert.throws(() => resolveFactory(tree), /standalone/);
});

test("explicit import, immutable binding, queue-time pinning and object retention", (t) => {
  const { tree, home, dir } = setup(t);
  const s = new Store(home, Date.now, dir);
  t.after(() => s.close());
  const queued = {
    command: "create",
    runId: "before",
    requestId: "a",
    expectedVersion: 0,
  } as const;
  s.begin(queued);
  const first = importFactory(s, resolveFactory(tree));
  assert.equal(first.activeRevision, null);
  assert.equal(bindFactory(s, first.revision).generation, 1);
  assert.equal(bindFactory(s, first.revision).generation, 1);
  assert.equal(s.show("before").revision, undefined);
  s.begin({ ...queued, runId: "after", requestId: "b" });
  assert.equal(s.show("after").revision, first.revision);
  const previous = showFactory(s);
  const prompt = "stages/implement.md";
  writeFileSync(join(tree, prompt), "An edited prompt.");
  const candidate = resolveFactory(tree);
  assert.throws(() => importFactory(s, candidate, true), /different revision/);
  assert.equal(factoryStatus(s).latest?.revision, first.revision);
  const next = importFactory(s, candidate);
  assert.notEqual(next.revision, first.revision);
  assert.throws(() => bindFactory(s, next.revision), /already bound/);
  assert.deepEqual(factoryStatus(s).changedFiles, [prompt]);
  assert.deepEqual(showFactory(s), previous);
  assert.equal(
    showFactory(s, next.revision).manifest.blueprint.stages[1]!.prompt,
    "An edited prompt.",
  );
  assert.deepEqual(cleanup(s.db, s.root, true).orphans, []);
  s.rebuild();
  assert.equal(s.show("after").revision, first.revision);
  assert.equal(
    s.db.prepare("SELECT revision FROM run_revisions").get()?.revision,
    first.revision,
  );
  backup(s.db, s.root, join(dir, "copy"));
  restore(join(dir, "copy"), join(dir, "restored"));
  const restored = new Store(join(dir, "restored"), Date.now, dir);
  t.after(() => restored.close());
  assert.deepEqual(showFactory(restored), previous);
  assert.deepEqual(factoryStatus(restored), factoryStatus(s));
  rmSync(join(home, "objects", first.revision));
  assert.throws(() => showFactory(s), /missing/);
  const result = s.begin({
    command: "reconcile",
    runId: "after",
    requestId: "c",
  });
  assert.ok("result" in result && result.result.state === "needs_inspection");
  assert.equal(s.validate("after").valid, false);
});

test("CLI validation and import never execute hc, invalid import leaves binding untouched", (t) => {
  const { tree, home, edit, dir } = setup(t);
  const cliPath = join(process.cwd(), "src/cli.ts");
  const opts = {
    cwd: dir,
    encoding: "utf8" as const,
    env: { ...process.env, SHEEP_FACTORY_HOME: home, PATH: "" },
  };
  const cli = (...args: string[]) =>
    JSON.parse(
      execFileSync(process.execPath, [cliPath, "factory", ...args], opts),
    );
  const validated = cli("validate", tree);
  assert.equal(cli("status").activeRevision, null);
  const saved = cli("import", tree, "--bind");
  assert.equal(saved.activeRevision, validated.revision);
  assert.deepEqual(cli("graph").stages, validated.manifest.blueprint.stages);
  edit(root, "to: review", "to: end");
  const rejected = spawnSync(
    process.execPath,
    [cliPath, "factory", "import", tree, "--bind"],
    opts,
  );
  assert.equal(rejected.status, 1);
  assert.equal(JSON.parse(rejected.stdout).diagnostics[0].code, "unsupported");
  assert.equal(cli("status").activeRevision, saved.revision);
  assert.equal(cli("show").revision, saved.revision);
});

test("onboarding databases gain runner support without replaying factory migrations", (t) => {
  const { home } = setup(t);
  const original = new Store(home);
  const { revision } = importFactory(original, resolveFactory(example));
  original.db.exec(`
    DROP TABLE mcp_probes; DROP TABLE mcp_approvals; ALTER TABLE project_settings DROP COLUMN activity; ALTER TABLE project_settings DROP COLUMN parallel; ALTER TABLE occurrences DROP COLUMN pid;
    DROP TABLE machine_identity;
    DROP TABLE factory_disconnects; DROP TABLE live_events; DROP TABLE webhook_receipts; DROP TABLE event_deliveries; DROP TABLE event_intake; DROP TABLE event_grants; DROP TABLE IF EXISTS factory_checkout;
    DROP TABLE runner_queue;
    ALTER TABLE remote_permissions DROP COLUMN manage;
    ALTER TABLE project_destinations DROP COLUMN herdr_id;
    ALTER TABLE project_destinations DROP COLUMN herdr_target;
    ALTER TABLE project_destinations DROP COLUMN checkout;
    UPDATE factory_imports SET starter_destination = 'example';
    PRAGMA user_version=13;
  `);
  original.close();
  const updated = new Store(home);
  t.after(() => updated.close());
  assert.equal(
    updated.db
      .prepare(
        "SELECT starter_destination FROM factory_imports WHERE revision=?",
      )
      .get(revision)?.starter_destination,
    "example",
  );
  assert.deepEqual(
    updated.db
      .prepare("SELECT transmission, abandoned FROM runner_queue")
      .all(),
    [],
  );
});

test("opening a phase 2 store backs it up before migrating", (t) => {
  const { home } = setup(t);
  mkdirSync(home);
  const db = new DatabaseSync(join(home, "factory.sqlite"));
  db.exec(
    readFileSync("src/storage/schema.sql", "utf8") + "\nPRAGMA user_version=1;",
  );
  db.exec("INSERT INTO projects VALUES('old','machine','repo')");
  db.close();
  const store = new Store(home);
  t.after(() => store.close());
  assert.equal(store.db.prepare("PRAGMA user_version").get()?.user_version, 31);
  assert.equal(active(store).activeRevision, null);
  const dir = readdirSync(home).find((name) =>
    name.startsWith("pre-migration-"),
  )!;
  const old = new DatabaseSync(join(home, dir, "factory.sqlite"), {
    readOnly: true,
  });
  t.after(() => old.close());
  assert.equal(old.prepare("PRAGMA user_version").get()?.user_version, 1);
  for (const d of [old, store.db])
    assert.equal(
      d.prepare("SELECT root FROM projects WHERE project_id='old'").get()?.root,
      "repo",
    );
});

test("worker overrides replace default hook lists and credential maps", (t) => {
  const { tree, edit } = setup(t);
  edit(
    root,
    "workerDefaults:",
    "workerDefaults:\n  hooks: [{format: cursor, path: /hooks}]\n  secrets: [SERVICE_TOKEN]\n  mcpServers: {files: {command: test}}",
  );
  for (const name of ["builder", "foreman", "reviewer"]) {
    edit(
      "workers/" + name + "/worker.md",
      "---\n",
      "---\nhooks: []\nsecrets: []\nmcpServers: {}\n",
    );
  }
  assert.equal(
    resolveFactory(tree).manifest.workers.builder?.role,
    "implement",
  );
  edit(
    root,
    "workerDefaults:",
    "hooks: [{format: cursor, path: /hooks}]\nworkerDefaults:",
  );
  assert.throws(() => resolveFactory(tree), /runs hooks in the cursor format/);
});

test("workers declare MCP servers with a tool list and inherit them from defaults", (t) => {
  const { tree, edit } = setup(t);
  const file = join(tree, builder);
  const original = readFileSync(file, "utf8");
  const reject = (pattern: RegExp, field?: string) =>
    assert.throws(
      () => resolveFactory(tree),
      (error: unknown) =>
        error instanceof FactoryError &&
        error.diagnostic.code === "unsupported" &&
        pattern.test(error.diagnostic.message) &&
        (!field || error.diagnostic.field === field),
    );
  writeFileSync(
    file,
    original.replace(
      "---\n",
      "---\nsecrets: [TOKEN]\nmcpServers:\n  files: {command: files-mcp, args: [serve], x-herdr-tools: [read, write]}\n",
    ),
  );
  const resolved = resolveFactory(tree);
  const [files] = resolved.manifest.workers.builder!.mcp!;
  assert.deepEqual(
    [files!.name, files!.transport, files!.tools, files!.secrets],
    ["files", "command", ["read", "write"], ["TOKEN"]],
  );
  assert.equal(resolved.manifest.adapters.mcp, "broker-v1");
  assert.equal(resolved.manifest.workers.reviewer!.mcp, undefined);
  writeFileSync(
    file,
    original.replace(
      "---\n",
      "---\nmcpServers:\n  files: {command: files-mcp}\n",
    ),
  );
  reject(/x-herdr-tools/, "/mcpServers/files/x-herdr-tools");
  writeFileSync(
    file,
    original.replace(
      "---\n",
      "---\nsecrets: [TOKEN]\nmcpServers:\n  docs: {url: https://mcp.example.com/mcp, x-herdr-tools: [search]}\n",
    ),
  );
  reject(/Secrets reach MCP servers only/, "/secrets");
  writeFileSync(
    file,
    original.replace(
      "---\n",
      "---\nsecrets: [TOKEN]\nmcpServers:\n  docs: {url: https://mcp.example.com/mcp, x-herdr-tools: [search], x-herdr-auth: {header: Authorization, scheme: Bearer, secret: TOKEN}}\n",
    ),
  );
  const docs = resolveFactory(tree).manifest.workers.builder!.mcp![0]!;
  assert.deepEqual(docs.secrets, ["TOKEN"]);
  writeFileSync(file, original);
  edit(
    root,
    "workerDefaults:",
    "workerDefaults:\n  mcpServers: {pen: {command: pen-mcp, x-herdr-tools: [open]}}",
  );
  const inherited = resolveFactory(tree).manifest.workers;
  assert.deepEqual(
    Object.values(inherited).map((w) => w.mcp?.[0]?.name),
    Object.values(inherited).map(() => "pen"),
  );
  edit(
    root,
    "workerDefaults:",
    "mcpServers: {pen: {command: pen-mcp, x-herdr-tools: [open]}}\nworkerDefaults:",
  );
  reject(/Declare MCP servers in workerDefaults or worker.md/, "/mcpServers");
});

test("require local workers, supported credentials, valid settings and nonempty instructions", (t) => {
  const { tree } = setup(t);
  const file = join(tree, builder);
  for (const declaration of [
    "extends: warp/demo/builder@v1",
    "secrets: [TOKEN]",
    "mcpServers: {files: {command: test}}",
    "mcpServers: {files: {command: test, x-herdr-tools: [a], x-herdr-x: 1}}",
    "harness: {auth: {source: environment}}",
    "harness: {reasoningLevel: unknown}",
    "x-herdr: {version: 1}",
  ]) {
    writeFileSync(file, "---\n" + declaration + "\n---\nBuild a fix.");
    assert.throws(
      () => resolveFactory(tree),
      (error: unknown) =>
        error instanceof FactoryError &&
        error.diagnostic.code ===
          (declaration.startsWith("extends:") ? "unresolved" : "unsupported"),
    );
  }
  writeFileSync(file, "---\n---\n ");
  assert.throws(() => resolveFactory(tree), /nonempty/);
});

test("prompt file symlink and unsupported conditional route are rejected", (t) => {
  const { dir, tree, edit } = setup(t);
  const prompt = join(tree, "stages/implement.md");
  const outside = join(dir, "external");
  writeFileSync(outside, "private");
  rmSync(prompt);
  symlinkSync(outside, prompt);
  assert.throws(() => resolveFactory(tree), /symbolic link/);
  rmSync(prompt);
  writeFileSync(prompt, "fix");
  edit(
    root,
    "to: review",
    "to: [{stage: review, when: yes}, {stage: end, when: no}]",
  );
  assert.throws(() => resolveFactory(tree), /disposition gate/);
});

test("task scorer defaults stay independent of workers and pin the complete rubric", (t) => {
  const { tree, edit } = setup(t),
    file = "scorers/delivery/scorer.md";
  edit(file, "model: herdr-checks-v1", "");
  assert.throws(() => resolveFactory(tree), /scorerDefaults/);
  edit(root, "x-herdr:", "scorerDefaults: {model: judge}\nx-herdr:");
  const a = resolveFactory(tree).manifest;
  assert.equal(a.scorer?.model, "judge");
  assert.equal(a.workers.reviewer?.harness.model, "gpt-6.2-sol");
  edit(file, "Mark clean", "Only mark clean");
  assert.notEqual(
    a.scorer?.version,
    resolveFactory(tree).manifest.scorer?.version,
  );
});
for (const [before, after] of [
  ["scopeMode: task", "workers: [foreman]"],
  ["scopeMode: task", "stages: [review]"],
  ["needs-work", "clean"],
  ["score: 1", "score: 0.1"],
  ["samplingRate: 100", "samplingRate: 101"],
  ["scopeMode: task", "scopeMode: task\nstages: [review]"],
] as const)
  test("reject invalid task scorer " + after, (t) => {
    const { tree, edit } = setup(t);
    edit("scorers/delivery/scorer.md", before, after);
    assert.throws(() => resolveFactory(tree), FactoryError);
  });

const controlsBlock =
  "x-herdr:\n  version: 1\n  maxAttempts: 3\n  checks: [node-test]\n  shadowThreshold: 8.8\n";
for (const [controls, code, field, message] of [
  ["x-herdr: 3\n", "invalid", "/x-herdr", /versioned controls mapping/],
  ["x-herdr: {}\n", "unsupported", "/x-herdr/version", /Set version to 1/],
  ["x-herdr: {version: 2}\n", "unsupported", "/x-herdr/version", /version/],
  [
    "x-herdr: {version: 1, retries: 2}\n",
    "unsupported",
    "/x-herdr/retries",
    /maxAttempts/,
  ],
  [
    "x-herdr: {version: 1, maxAttempts: 0}\n",
    "invalid",
    "/x-herdr/maxAttempts",
    /positive integer/,
  ],
  [
    "x-herdr: {version: 1, maxAttempts: 1.5}\n",
    "invalid",
    "/x-herdr/maxAttempts",
    /positive integer/,
  ],
  [
    "x-herdr: {version: 1, checks: [node-test, node-test]}\n",
    "invalid",
    "/x-herdr/checks",
    /distinct/,
  ],
  [
    "x-herdr: {version: 1, checks: [shell]}\n",
    "unsupported",
    "/x-herdr/checks/0",
    /registered check ID/,
  ],
  [
    "x-herdr: {version: 1, shadowThreshold: 11}\n",
    "invalid",
    "/x-herdr/shadowThreshold",
    /between 0 and 10/,
  ],
  [
    "x-herdr: {version: 1, shadowSamplingRate: -1}\n",
    "invalid",
    "/x-herdr/shadowSamplingRate",
    /0 to 100/,
  ],
] as const)
  test("x-herdr schema rejects " + controls.trim(), (t) => {
    const { tree, edit } = setup(t);
    edit(root, controlsBlock, controls);
    assert.throws(
      () => resolveFactory(tree),
      (e: unknown) => {
        assert.ok(e instanceof FactoryError, String(e));
        assert.equal(e.diagnostic.file, root);
        assert.equal(e.diagnostic.code, code);
        assert.equal(e.diagnostic.field, field);
        assert.match(e.diagnostic.message, message);
        return true;
      },
    );
  });

test("x-herdr schema defaults omitted controls and lists every registered check", (t) => {
  const { tree, edit } = setup(t);
  edit(root, controlsBlock, "");
  const { settings } = resolveFactory(tree).manifest;
  assert.equal(settings.maxAttempts, 3);
  assert.deepEqual(
    settings.checks.map((c) => c.id),
    ["node-test"],
  );
  const schema = JSON.parse(
    readFileSync("schemas/sheep-factory.schema.json", "utf8"),
  );
  assert.deepEqual(schema.$defs.controls.properties.checks.items.enum, [
    ...checkRegistry.keys(),
  ]);
});

test("factory schemas writes a self-contained bundle and editor comments", (t) => {
  const { tree } = setup(t);
  const before = resolveFactory(tree).manifest;
  const tasks = join(tree, "benchmarks/records/tasks");
  mkdirSync(tasks, { recursive: true });
  writeFileSync(join(tree, "benchmarks/records/suite.yaml"), "name: records\n");
  writeFileSync(
    join(tasks, "retry.yaml"),
    "# yaml-language-server: $schema=old.json\ntitle: retry\n",
  );
  const first = writeSchemas(tree);
  assert.equal(first.directory, ".schemas/open-factory-0.2.0");
  assert.deepEqual(first.annotated, [
    "factory.yaml",
    "benchmarks/records/suite.yaml",
    "benchmarks/records/tasks/retry.yaml",
  ]);
  assert.match(
    readFileSync(join(tree, root), "utf8"),
    /^# yaml-language-server: \$schema=\.schemas\/open-factory-0\.2\.0\/sheep-factory\.schema\.json\nschemaVersion/,
  );
  assert.equal(
    readFileSync(join(tasks, "retry.yaml"), "utf8"),
    "# yaml-language-server: $schema=../../../.schemas/open-factory-0.2.0/herdr-benchmark-task.schema.json\ntitle: retry\n",
  );
  assert.equal(
    modeline(
      "benchmarks/records/suite.yaml",
      "herdr-benchmark-suite.schema.json",
    ),
    "# yaml-language-server: $schema=../../.schemas/open-factory-0.2.0/herdr-benchmark-suite.schema.json\n",
  );
  assert.deepEqual(writeSchemas(tree).annotated, []);

  const folder = join(tree, first.directory);
  const ajv = new Ajv2020({ strict: false });
  for (const name of readdirSync(folder))
    if (name.endsWith(".json"))
      ajv.addSchema(JSON.parse(readFileSync(join(folder, name), "utf8")), name);
  const validate = ajv.getSchema("sheep-factory.schema.json")!;
  const yaml = readFileSync(join(tree, root), "utf8");
  assert.ok(validate(parse(yaml)), JSON.stringify(validate.errors));
  assert.equal(
    validate(parse(yaml.replace("version: 1", "version: 2"))),
    false,
  );

  rmSync(join(tree, "benchmarks"), { recursive: true });
  assert.deepEqual(resolveFactory(tree).manifest.settings, before.settings);
});

test("factory schemas refuses a linked bundle folder", (t) => {
  const { dir, tree } = setup(t);
  mkdirSync(join(dir, "elsewhere"));
  symlinkSync(join(dir, "elsewhere"), join(tree, ".schemas"));
  assert.throws(() => writeSchemas(tree), /Links are not followed/);
  assert.deepEqual(readdirSync(join(dir, "elsewhere")), []);
});

test("system files from Finder or Windows don't block a factory", (t) => {
  const { tree } = setup(t);
  const clean = resolveFactory(tree).revision;
  for (const dir of ["", "workers/builder", "skills/retry"])
    writeFileSync(join(tree, dir, ".DS_Store"), "finder");
  writeFileSync(join(tree, "workers/builder/Thumbs.db"), "windows");
  assert.equal(resolveFactory(tree).revision, clean);
});
