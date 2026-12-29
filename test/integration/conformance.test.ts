import { isolateAccounts } from "../support/checkout.ts";
import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { branchFixture } from "../support/blueprint.ts";
import { fixtureCodex } from "../support/codex.ts";
import { localCore } from "../support/core.ts";
import { demoTask, seed } from "../../src/delivery/demo.ts";
import { create, decide, drive } from "../../src/delivery/engine.ts";
import { git } from "../../src/delivery/git.ts";
import { load } from "../../src/delivery/records.ts";
import { envelope } from "../../src/commands.ts";
import { factoryCommand } from "../../src/factory/cli.ts";
import { openDraft } from "../../src/factory/editor.ts";
import { resolveFactory } from "../../src/factory/resolve.ts";
import {
  active,
  importFactory,
  showSnapshot,
} from "../../src/factory/revisions.ts";
import { upstream } from "../../src/factory/source.ts";
import { readObject } from "../../src/storage/artifacts.ts";
import {
  emitEvent,
  eventAccess,
  eventHistory,
  eventTriggers,
} from "../../src/machine/events.ts";
import { automationSchedules } from "../../src/machine/automation-schedules.ts";
import {
  configure,
  history,
  schedules,
  tick,
} from "../../src/machine/schedules.ts";
import { mutate } from "../../src/panel/bridge.ts";
import { snapshot } from "../../src/panel/snapshot.ts";
import { quality } from "../../src/quality/report.ts";
import { Store } from "../../src/storage/store.ts";

function machines(t: TestContext) {
  const cwd = process.cwd();
  const root = realpathSync(mkdtempSync(join(tmpdir(), "hf-conformance-")));
  isolateAccounts(t, root);
  const stores: Store[] = [];
  let clock = Date.parse("2026-12-21T09:00Z");
  t.after(() => {
    process.chdir(cwd);
    for (const store of stores) store.close();
    rmSync(root, { recursive: true, force: true });
  });
  function open(project: string, name = "state") {
    process.chdir(project);
    const store = new Store(join(root, name), () => clock);
    stores.push(store);
    return store;
  }
  return { cwd, root, open, set: (at: string) => (clock = Date.parse(at)) };
}

function environment(t: TestContext, name: string, value: string) {
  const prior = process.env[name];
  process.env[name] = value;
  t.after(() => {
    if (prior === undefined) delete process.env[name];
    else process.env[name] = prior;
  });
}

function put(tree: string, file: string, text: string) {
  const path = join(tree, file);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text);
}

const { core } = localCore();
const send = (store: Store, command: string, input: object = {}) =>
  mutate(store, core, {
    version: 1,
    requestId: randomUUID(),
    projectId: store.projectId,
    command,
    ...input,
  });

function review(store: Store, input: object = {}) {
  const { activeRevision: base, generation } = active(store);
  const request = {
    mode: "edit",
    base,
    source: base,
    generation,
    token: null,
    edits: [],
    ...input,
  };
  const result = send(store, "reviewFactory", request);
  assert.ok(result.candidate, JSON.stringify(result));
  return {
    result,
    request: {
      ...request,
      candidate: result.candidate,
      comparison: result.comparison,
    },
  };
}

const count = (store: Store, table: string) =>
  store.db.prepare("SELECT count(*) AS n FROM " + table).get()!.n;

function files(root: string): string[] {
  return readdirSync(root, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name));
}

test("a second checkout receives shared definitions and no local authority", (t) => {
  const { root, open } = machines(t);
  const origin = join(root, "origin.git"),
    first = join(root, "first"),
    second = join(root, "second"),
    started = join(root, "started");
  seed(started, { factory: true });
  git(root, "clone", "-q", "--bare", started, origin);
  git(root, "clone", "-q", origin, first);
  const store = open(first, "machine-a");
  const tree = join(first, ".factory");
  assert.deepEqual(snapshot(store).discovered, [tree]);
  assert.ok(
    "revision" in factoryCommand(store.root, ["import", tree, "--bind"]),
  );

  const automation = "automations/triage/automation.md";
  const { request } = review(store, {
    edits: [
      {
        path: "stages/implement.md",
        content:
          readFileSync(join(tree, "stages/implement.md"), "utf8") +
          "Name the regression test after the bug.\n",
      },
      {
        path: automation,
        content:
          "---\ntriggers:\n  - {provider: custom, event: retry.failed}\n  - {provider: schedule, event: cron_fired, schedule: {cron: '0 8 * * *'}}\n---\nInvestigate the retry.\n",
      },
    ],
  });
  send(store, "activateFactory", request);
  assert.deepEqual(git(first, "status", "--porcelain", "-uall").split("\n"), [
    " M .factory/stages/implement.md",
    "?? .factory/" + automation,
  ]);
  const diff = git(first, "diff");
  assert.match(diff, /^\+Name the regression test after the bug\.$/m);
  assert.equal(diff.match(/^[-+][^-+]/gm)?.length, 1);

  const secret = "private-" + randomUUID();
  const trigger = eventTriggers(store)[0]!;
  eventAccess(store, trigger.id, "authorize", trigger.review);
  const schedule = automationSchedules(store)[0]!;
  configure(store, schedule.id, "authorize", schedule.review);
  put(store.root, "codex-login/auth.json", secret);
  create(store, "local-run", { ...demoTask, task: demoTask.task + secret });
  assert.ok(files(store.root).some((f) => readFileSync(f).includes(secret)));

  git(first, "add", ".factory");
  git(first, "commit", "-qm", "Triage failed retries");
  git(first, "push", "-q", "origin", "HEAD:main");
  git(root, "clone", "-q", origin, second);
  const other = open(second, "machine-b");
  const before = snapshot(other);
  assert.deepEqual(before.discovered, [join(second, ".factory")]);
  assert.equal(before.activeRevision, null);
  for (const table of [
    "deliveries",
    "schedules",
    "event_grants",
    "event_intake",
    "factory_bindings",
  ])
    assert.equal(count(other, table), 0, table);
  factoryCommand(other.root, ["import", join(second, ".factory"), "--bind"]);
  assert.equal(active(other).activeRevision, active(store).activeRevision);
  assert.equal(eventTriggers(store)[0]!.enabled, true);
  assert.equal(eventTriggers(other)[0]!.enabled, false);
  assert.equal(
    schedules(store).some((r) => r.enabled),
    true,
  );
  assert.equal(
    schedules(other).some((r) => r.enabled),
    false,
  );
  assert.throws(() =>
    eventAccess(other, trigger.id, "authorize", trigger.review),
  );
  assert.equal(count(other, "deliveries"), 0);
  assert.equal(git(second, "status", "--porcelain", "--ignored"), "");
  for (const place of [second, other.root, origin])
    for (const file of files(place)) {
      const bytes = readFileSync(file);
      assert.ok(!bytes.includes(secret), file);
      if (place !== other.root) assert.ok(!bytes.includes(store.root), file);
    }
});

test("a schedule migration survives interruption, an outside edit and a restore without a second run", async (t) => {
  const { cwd, root, open, set } = machines(t);
  const project = join(root, "project"),
    tree = join(project, ".factory");
  seed(project, { factory: true });
  let store = open(project);
  const { revision: base } = importFactory(store, resolveFactory(tree), true);
  const spec = {
    adapter: "codex",
    taskType: "Audit",
    zone: "UTC",
    time: "09:05",
    task: demoTask,
  };
  configure(store, "daily", "add", spec);
  configure(store, "daily", "enable");
  const local = schedules(store).find((r) => r.id === "daily")!;
  assert.ok("convert" in local && local.convert && "review" in local.convert);
  configure(store, "daily", "convert", local.convert.review);
  const draft = openDraft(store, { source: base });
  const edit = { token: draft.token, edits: draft.edits };
  const command = {
    version: 1,
    requestId: randomUUID(),
    projectId: store.projectId,
    command: "activateFactory",
    ...review(store, edit).request,
  };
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
fs.linkSync=(...args)=>{link(...args);process.exit(73)};
syncBuiltinESMExports();
mutate(store,{},${JSON.stringify(command)});
`,
    ],
    { cwd: project, encoding: "utf8", timeout: 15000 },
  );
  assert.equal(child.status, 73, child.stderr);
  const path = join(tree, local.convert.path!);
  assert.ok(files(tree).includes(path));

  store = open(project);
  assert.equal(snapshot(store).interruptedSave, true);
  assert.ok(!files(tree).includes(path));
  assert.equal(active(store).activeRevision, base);
  assert.equal(schedules(store).find((r) => r.id === "daily")?.enabled, true);

  const prompt = join(tree, "stages/implement.md");
  const outside = readFileSync(prompt, "utf8") + "Keep the existing exports.\n";
  writeFileSync(prompt, outside);
  assert.throws(() => mutate(store, core, command), /changed/);
  const { conflicts, fingerprint } = send(store, "reviewFactory", {
    mode: "edit",
    base,
    source: base,
    generation: 1,
    ...edit,
  }).repository;
  assert.deepEqual(
    conflicts.map((c: { path: string }) => c.path),
    ["stages/implement.md"],
  );
  const again = review(store, {
    ...edit,
    resolution: { fingerprint, choices: { "stages/implement.md": "disk" } },
  });
  assert.deepEqual(again.result.repository.conflicts, []);
  send(store, "activateFactory", again.request);
  assert.equal(readFileSync(prompt, "utf8"), outside);
  assert.ok(files(tree).includes(path));
  assert.equal(schedules(store).filter((r) => r.enabled).length, 0);

  const row = automationSchedules(store)[0]!;
  assert.deepEqual(row.next, local.next);
  configure(store, row.id, "authorize", row.review);
  environment(t, "SHEEP_FACTORY_CODEX", fixtureCodex(root));
  const offline = { ...core, codexCredential: () => "configured" as const };
  const run = () => tick(store, offline, () => {});
  set("2026-12-21T09:05:10Z");
  await run();
  await run();
  store = open(project);
  await run();
  assert.equal(count(store, "deliveries"), 1);
  assert.deepEqual(
    history(store, row.id).map((e) => e.status),
    ["submitted"],
  );
  assert.equal(history(store, "daily").length, 0);

  const restore = review(store, { mode: "revision", source: base });
  assert.equal(restore.result.kind, "restore");
  send(store, "activateFactory", restore.request);
  assert.equal(active(store).activeRevision, base);
  assert.ok(!files(tree).includes(path));
  for (const day of ["22", "23"]) {
    set("2026-12-" + day + "T09:05:10Z");
    await run();
  }
  assert.equal(count(store, "deliveries"), 1);
  assert.equal(schedules(store).filter((r) => r.enabled).length, 0);
});

test("an authorized event reaches a scored patch through a gate, a lost Core and stale approvals", (t) => {
  const { root, open } = machines(t);
  const project = join(root, "project");
  seed(project, { factory: true });
  const { factory, config, yaml } = branchFixture(project);
  writeFileSync(
    config,
    yaml
      .replace(
        "prompt: Choose the next step.",
        `prompt: Choose the next step.
      gates:
        Approach: {prompt: "Investigate first?", outputs: Investigate or Implement}`,
      )
      .replace(
        "A retry can duplicate a reminder.",
        'Gate "Approach" = "Investigate"',
      )
      .replace("The bug is reproducible.", 'Gate "Approach" = "Implement"'),
  );
  const scorer = readFileSync(
    join(factory, "scorers/delivery/scorer.md"),
    "utf8",
  );
  put(
    factory,
    "scorers/patch/scorer.md",
    scorer
      .replace("Delivery efficiency", "Patch")
      .replace("scopeMode: task", "stages: [implement]"),
  );
  put(
    factory,
    "automations/triage/automation.md",
    "---\ntriggers:\n  - {provider: custom, event: retry.failed, filter: {service: reminders}}\n---\nFix the duplicated reminder.\n",
  );
  put(factory, "webhooks/alerts.yaml", "secretName: ALERTS\n");
  git(project, "add", ".");
  git(project, "commit", "-qm", "Triage retries");
  const store = open(project);
  const refused = factoryCommand(store.root, ["import", factory, "--bind"]);
  process.exitCode = undefined;
  assert.ok("executable" in refused && !refused.executable);
  assert.equal(refused.diagnostics[0]?.file, "webhooks/alerts.yaml");
  assert.equal(active(store).activeRevision, null);
  git(project, "rm", "-q", ".factory/webhooks/alerts.yaml");
  git(project, "commit", "-qm", "Drop the unsupported webhook");
  importFactory(store, resolveFactory(factory), true);

  environment(t, "SHEEP_FACTORY_CODEX", fixtureCodex(root));
  environment(t, "CODEX_API_KEY", "fixture");
  const local = localCore();
  const offline = {
    ...local.core,
    codexCredential: () => "configured" as const,
  };
  const emit = (id: string) => {
    const result = emitEvent(
      store,
      offline,
      "retry.failed",
      id,
      { service: "reminders", note: "private-note" },
      false,
      () => {},
    );
    assert.ok(!result.dryRun);
    return result.results[0]!;
  };
  assert.equal(emit("early").status, "rejected");
  const trigger = eventTriggers(store)[0]!;
  eventAccess(store, trigger.id, "authorize", trigger.review);
  const { runId, status } = emit("alert-1");
  assert.equal(status, "dispatched");
  const id = String(runId);

  const lost = {
    ...offline,
    launch(job: Parameters<typeof offline.launch>[0]) {
      offline.launch(job);
      throw Error("Lost reply");
    },
    find: () => {
      throw Error("Core is offline");
    },
  };
  assert.equal(drive(store, lost, id).state, "inspection");
  assert.equal(local.terminals.size, 1);
  const waiting = drive(store, offline, id);
  assert.equal(waiting.pendingGate?.name, "Approach", waiting.reason);
  const answer = {
    version: 1,
    command: "answer",
    requestId: "approach",
    projectId: store.projectId,
    runId: id,
    expectedVersion: waiting.version,
    gate: waiting.pendingGate,
    answer: "Investigate",
  };
  const receipt = envelope(store, offline, answer);
  assert.ok(receipt.ok, JSON.stringify(receipt));
  assert.deepEqual(envelope(store, offline, answer), receipt);
  assert.equal(
    envelope(store, offline, { ...answer, requestId: "late" }).ok,
    false,
  );

  const done = drive(store, offline, id);
  assert.equal(done.state, "await_owner", done.reason);
  assert.deepEqual(
    done.routeLog?.filter((e) => e.from === "plan").map((e) => e.to),
    ["diagnose"],
  );
  assert.equal(done.adapter, "codex");
  assert.equal(done.check?.exit, 0);
  const executions = [...local.terminals.values()].map((x) => x.labels);
  assert.equal(
    new Set(executions.map((x) => JSON.stringify(x))).size,
    executions.length,
  );
  assert.throws(
    () =>
      decide(
        store,
        id,
        { ...done.gate!, evidenceDigest: "0".repeat(64) },
        "accept",
        "",
      ),
    /gate/,
  );
  assert.equal(load(store, id).state, "await_owner");
  assert.equal(decide(store, id, done.gate!, "accept", "").state, "accepted");
  assert.equal(git(project, "status", "--porcelain"), "");

  const [scored] = quality(store).cases;
  assert.equal(scored?.taskScore?.label, "clean");
  assert.deepEqual(
    scored?.scores?.filter((s) => s.name === "Patch").map((s) => s.label),
    ["clean"],
  );
  assert.equal(emit("alert-1").runId, id);
  assert.equal(count(store, "deliveries"), 1);

  const next = review(store, {
    edits: [
      { path: "stages/implement.md", content: "Keep the patch small.\n" },
    ],
  });
  send(store, "activateFactory", next.request);
  assert.equal(emit("alert-2").status, "rejected");
  assert.throws(() =>
    eventAccess(store, trigger.id, "authorize", trigger.review),
  );
  assert.equal(count(store, "deliveries"), 1);
  assert.ok(
    !JSON.stringify(eventHistory(store, trigger.id)).includes("private-note"),
  );
});

const example = (file: string) =>
  readFileSync(
    new URL("../../examples/reminders/" + file, import.meta.url),
    "utf8",
  );
const yaml = example("factory.yaml");
const worker = "workers/builder/worker.md";
const root = (text: string) => ({ "factory.yaml": yaml + text + "\n" });
const builder = (line: string) => ({
  [worker]: example(worker).replace("---\n", "---\n" + line + "\n"),
});
const automation = (trigger: string) => ({
  "automations/check/automation.md":
    "---\ntriggers:\n  - " + trigger + "\n---\nCheck the retry.\n",
});
const hook = (format: string) =>
  root(
    "hooks:\n  - {format: " +
      format +
      ", repository: {owner: example, name: reminders}, path: rules/release}",
  );
const suite = "benchmarks/records/suite.yaml";
type Edits = Record<string, string>;
const declarations: Record<string, Edits> = {
  "Workers, skills and a linear workflow": {},
  "`x-` extension fields": root("x-team: {owner: platform}"),
  "Scorers for tasks, stages and workers": {
    "scorers/patch/scorer.md": example("scorers/delivery/scorer.md")
      .replace("Delivery efficiency", "Patch")
      .replace("scopeMode: task", "stages: [implement]"),
  },
  "UTC schedule triggers": automation(
    "{provider: schedule, event: cron_fired, schedule: {cron: '0 8 * * *'}}",
  ),
  "Local `custom` event triggers": automation(
    "{provider: custom, event: retry.failed}",
  ),
  "Triggers from other providers": automation(
    "{provider: github, event: pull_request.opened}",
  ),
  "GitHub webhook sources and triggers": {
    "webhooks/github.yaml":
      "authMode: signature\nsignatureScheme: github\nsecretName: GITHUB\n",
    ...automation("{provider: github, event: pull_request_opened}"),
  },
  "Other webhook sources": {
    "webhooks/alerts.yaml": "secretName: ALERTS\n",
  },
  "Native macOS runner": {
    "runners/mac.yaml": "platform: {os: macos}\n",
    ...builder("runner: mac"),
  },
  "Linux container runner": {
    "runners/linux.yaml":
      "platform: {os: linux, linux: {dockerImage: 'node:24'}}\n",
    ...builder("runner: linux"),
  },
  "Windows runner": {
    "runners/windows.yaml": "platform: {os: windows}\n",
    ...builder("runner: windows"),
  },
  "Runner setup commands": {
    "runners/mac.yaml": "platform: {os: macos}\nsetupCommands: [npm ci]\n",
    ...builder("runner: mac"),
  },
  "`cursor` write hooks": hook("cursor"),
  "Other hook formats": hook("sheep-paths-v1"),
  "Network policy": root("networkPolicy: {}"),
  "Managed secrets": builder("secrets: [TOKEN]"),
  "MCP servers on workers": builder(
    "mcpServers: {docs: {url: 'https://example.com', x-herdr-tools: [search]}}",
  ),
  "MCP servers at the top level, on scorers or as automation overrides": root(
    "mcpServers: {docs: {url: 'https://example.com', x-herdr-tools: [search]}}",
  ),
  "Worker harnesses": builder(
    "harness: {type: claude-code, model: claude-sonnet-4-6}",
  ),
  "Unknown worker harnesses": builder(
    "harness: {type: claude, model: example}",
  ),
  "Several repositories": {
    "factory.yaml": yaml.replace(
      "    name: reminders\n",
      "    name: reminders\n  - {owner: example, name: other}\n",
    ),
  },
  "Skills with auxiliary files": { "skills/retry/notes.txt": "Notes\n" },
  "Git imports without a selected source": {
    "imports/tools.yaml":
      "source: acme/components@main\nworkers: {include: [builder]}\n",
  },
  "Warp-hosted components": builder("runner: warp/core"),
  "Benchmark suites without local limits": {
    [suite]: "name: Records\nscopeMode: task\ntasks: [retry]\n",
    "benchmarks/records/tasks/retry.yaml":
      "title: Retry\nprompt: Fix the retry.\nsuccessCriteria: One reminder.\n",
  },
  "Another schema version": {
    "factory.yaml": yaml.replace("0.2.0", "9.0.0"),
  },
  "Missing references": builder("runner: missing"),
};

function published() {
  const page = readFileSync(
    new URL("../../docs/compatibility.md", import.meta.url),
    "utf8",
  );
  const rows = page
    .split("\n")
    .filter((line) => line.startsWith("| "))
    .map((line) => line.split(" | ").map((cell) => cell.replace(/^\| /, "")));
  return { page, rows: new Map(rows.map((row) => [row[0]!, row.slice(1, 3)])) };
}

test("the published support table matches the CLI, Desktop and launch checks", (t) => {
  const { root: home, open } = machines(t);
  const { page, rows } = published();
  const observed: Record<string, string[]> = {};
  let index = 0;
  for (const [name, edits] of Object.entries(declarations)) {
    const id = String(++index),
      project = join(home, id),
      tree = join(project, ".factory");
    seed(project, { factory: true });
    const store = open(project, "state-" + id);
    importFactory(store, resolveFactory(tree), true);
    let draft;
    try {
      draft = send(store, "reviewFactory", {
        mode: "edit",
        base: active(store).activeRevision,
        source: active(store).activeRevision,
        generation: 1,
        token: null,
        edits: Object.entries(edits).map(([path, content]) => ({
          path,
          content,
        })),
      });
    } catch (error) {
      assert.match(
        String(error),
        /Add a stage prompt, worker|Use each editable path/,
        name,
      );
    }
    const shared = Object.keys(edits).find((f) => f.startsWith("imports/"));
    if (shared) {
      const added = send(store, "previewImport", {
        directory: tree,
        addition: { alias: "tools", yaml: edits[shared] },
      });
      assert.equal(added.diagnostics[0]?.file, shared);
    }
    for (const [path, text] of Object.entries(edits)) put(tree, path, text);
    put(
      project,
      "rules/release/hooks.json",
      '{"version":1,"hooks":{"preToolUse":[{"command":"exit 0"}]}}',
    );
    git(project, "add", ".");
    git(project, "commit", "-qm", name);

    const fresh = open(project, "fresh-" + id);
    const cli = factoryCommand(fresh.root, ["validate", tree]);
    process.exitCode = undefined;
    assert.ok("valid" in cli && "revision" in cli);
    const desktop = send(fresh, "previewImport", { directory: tree });
    for (const key of ["revision", "valid", "executable", "diagnostics"])
      assert.deepEqual(
        desktop[key],
        cli[key as keyof typeof cli],
        name + " " + key,
      );
    const blocker = cli.diagnostics?.find((d) => d.severity === "error");
    assert.equal(!!blocker, !cli.executable, name);
    if (draft && blocker) {
      assert.equal(draft.candidate, undefined, name);
      assert.equal(draft.diagnostic?.file, blocker.file, name);
      assert.equal(draft.diagnostic?.code, blocker.code, name);
    } else if (draft) assert.equal(draft.candidate, cli.revision, name);
    factoryCommand(fresh.root, ["import", tree, "--bind"]);
    process.exitCode = undefined;
    assert.equal(
      active(fresh).activeRevision,
      cli.executable ? cli.revision : null,
      name,
    );
    if (cli.valid) {
      factoryCommand(fresh.root, ["import", tree]);
      const { manifest } = showSnapshot(fresh, cli.revision);
      for (const path of Object.keys(edits)) {
        if (path.includes("notes")) continue;
        const saved = manifest.files.find((f) => f.path === path);
        assert.ok(saved, name + " " + path);
        assert.equal(
          readObject(fresh.root, saved.digest).toString(),
          edits[path],
        );
      }
    }
    let result;
    if (blocker)
      result =
        blocker.code === "unsupported" && cli.valid
          ? "Blocked at import"
          : blocker.code === "unresolved"
            ? "Unresolved"
            : "Rejected";
    else {
      let launched = true;
      try {
        create(fresh, "run-" + id);
      } catch {
        launched = false;
      }
      assert.equal(count(fresh, "deliveries"), launched ? 1 : 0, name);
      result = !launched
        ? "Blocked at launch"
        : cli.diagnostics?.length
          ? "Kept, never started"
          : "Runs";
    }
    observed[name] = [result, draft || shared ? "Desktop or disk" : "Disk"];
  }
  assert.deepEqual(
    Object.fromEntries(
      Object.keys(observed).map((name) => [name, rows.get(name)]),
    ),
    observed,
  );
  for (const value of [
    upstream.commit,
    resolveFactory(join(home, "1", ".factory")).revision,
    upstream.bundle,
  ])
    assert.ok(page.includes(value), "Update docs/compatibility.md: " + value);
});
