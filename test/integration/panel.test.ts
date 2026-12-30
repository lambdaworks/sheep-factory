import { git } from "../../src/delivery/git.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { spawnSync } from "node:child_process";
import { dirname, join } from "node:path";
import { tmpdir } from "node:os";
import {
  cpSync,
  existsSync,
  mkdirSync,
  statSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { seed } from "../../src/delivery/demo.ts";
import { resolveFactory } from "../../src/factory/resolve.ts";
import { Store } from "../../src/storage/store.ts";
import { localCore } from "../support/core.ts";
import { panelCommand } from "../../src/panel/bridge.ts";

const model = await import(new URL("../../mod/model.js", import.meta.url).href);

const projectModel = await import(
  new URL("../../mod/views/project-model.js", import.meta.url).href
);
test("project search ranks the current and visited checkouts and separates machines", () => {
  const projects = ["old", "notes", "visited", "here"].map((projectId) => ({
    projectId,
    root: "/work/" + projectId,
    available: projectId !== "old",
  }));
  const remote = {
    name: "archive",
    projectId: "here",
    snapshot: { machine: "Mac Mini", identity: "original" },
  };
  const directory = { projects, destinations: [remote] };
  const visited = new Map([[projectModel.projectKey(projects[2]), {}]]);
  const list = projectModel.matches(directory, "", "here", visited);
  assert.deepEqual(
    list.local.map((p: { projectId: string }) => p.projectId),
    ["here", "visited", "notes", "old"],
  );
  assert.deepEqual(projectModel.matches(directory, " MiNi ", "here", visited), {
    local: [],
    remote: [remote],
  });
  assert.deepEqual(
    projectModel.matches(directory, "/WORK/n", "here", visited).local,
    [projects[1]],
  );
  assert.notEqual(
    projectModel.destinationKey(remote),
    projectModel.destinationKey({
      ...remote,
      snapshot: { ...remote.snapshot, identity: "other" },
    }),
  );
  const now = "2026-12-16T12:00:00Z";
  assert.equal(projectModel.cacheAge("2026-12-16T11:56:00Z", now), "4 min ago");
  assert.equal(projectModel.cacheAge("2026-12-15T11:59:00Z", now), "1 d ago");
  assert.equal(
    projectModel.cacheAge("2026-12-16T12:20:00Z", now),
    "Check destination clock",
  );
});
test("checkout bookmarks omit drafts, approval forms and missing run targets", () => {
  const view = {
    page: "Quality",
    selected: "run",
    data: { projectId: "a", root: "/first" },
  };
  const saved = projectModel.bookmark(
    {
      ...view,
      page: "New run",
      origin: view,
      preview: "secret",
      rejecting: "secret",
    },
    { tab: "checks", key: "gate", action: "secret" },
    { cohort: "production" },
  );
  assert.equal(saved.page, "Quality");
  assert.ok(!JSON.stringify(saved).includes("secret"));
  assert.notEqual(
    projectModel.projectKey(view.data),
    projectModel.projectKey({ ...view.data, root: "/second" }),
  );
  const d = { activeRevision: "new", runs: [] };
  assert.deepEqual(projectModel.resumeView(saved, d), { page: "Quality" });
  assert.equal(
    projectModel.resumeView(saved, { ...d, runs: [{ runId: "run" }] }).selected,
    "run",
  );
  assert.equal(
    projectModel.resumeView(saved, { ...d, activeRevision: null }),
    null,
  );
});
const diffModel = await import(
  new URL("../../mod/views/diff-model.js", import.meta.url).href
);
const runModel = await import(
  new URL("../../mod/views/run-model.js", import.meta.url).href
);
const changeModel = await import(
  new URL("../../mod/views/change-model.js", import.meta.url).href
);
function changeFixture() {
  const report = {
    digest: "pair",
    status: "eligible",
    pairs: 20,
    baseline: { falsePositives: 2, goodHeld: 0 },
    candidate: { falsePositives: 0, goodHeld: 0 },
  };
  return {
    projectId: "project",
    generation: 1,
    changes: [
      { kind: "threshold", id: "raise", comparison: "pair" },
      { kind: "benchmark", id: "test", comparison: "report" },
    ],
    improve: {
      proposals: [
        {
          draft: {
            digest: "raise",
            revision: "base",
            taskType: "Fix",
            evaluator: "checks",
          },
          comparisons: [{ ...report, digest: "earlier" }, report],
          available: true,
          approval: { comparison: "pair", requestId: "approve" },
        },
      ],
      benchmarks: [
        {
          id: "test",
          suite: "records",
          planDigest: "plan",
          decisionKey: "plan-test",
          plan: {
            patch: { path: "workers/builder/skills/test.md" },
            baseline: "base",
            limits: { taskFamily: "Fix" },
          },
          digest: "report",
          available: true,
          approval: { comparison: "report" },
          report: {
            state: "complete",
            verdict: "eligible",
            pairs: 2,
            wins: 2,
            losses: 0,
            ties: 0,
          },
        },
      ],
    },
  };
}

test("Suggestions and Experiments use the Work comparison and keep previous replays read only", () => {
  const data = changeFixture();
  const state = { data, proposal: "raise", comparison: "pair" };
  assert.deepEqual(
    changeModel.changes(data).map((c: { ready: boolean }) => c.ready),
    [true, true],
  );
  assert.equal(changeModel.changeActions(state).approve.requestId, "approve");
  assert.equal(
    changeModel.changeActions({ ...state, comparison: "earlier" }),
    null,
  );
  const benchmark = { data, benchmark: "test", comparison: "report" };
  assert.deepEqual(changeModel.changeActions(benchmark).reject, {
    command: "rejectBenchmark",
    experiment: "test",
    proposal: "plan-test",
    comparison: "report",
  });
  data.improve.benchmarks[0]!.report.state = "running";
  assert.equal(changeModel.changeActions(benchmark), null);
  data.changes = [];
  assert.equal(changeModel.changeActions(state).approve, null);
  data.improve.proposals[0]!.available = false;
  assert.equal(changeModel.changeActions(state), null);
});
test("the quality link follows an approval through undo without reopening its controls", () => {
  const data = changeFixture();
  const state = { data, benchmark: "test", comparison: "report" };
  const decision = {
    kind: "approve",
    digest: "accepted",
    revision: "next",
    policy: { taskType: "Fix", evaluator: "pinned" },
  };
  Object.assign(data.improve.benchmarks[0]!, { decision });
  assert.equal(changeModel.changeActions(state), null);
  assert.equal(changeModel.selectedChange(state).status, "Approved");
  Object.assign(data.improve, {
    history: [{ kind: "undo", activation: "accepted" }],
  });
  const entry = changeModel.selectedChange(state);
  assert.equal(entry.status, "Undone");
  assert.deepEqual(entry.quality, {
    revision: "next",
    taskType: "Fix",
    evaluator: "pinned",
  });
  assert.equal(entry.ready, false);
});
const reviewRun = {
  runId: "recent",
  state: "await_owner",
  version: 8,
  attempt: 2,
  canAccept: true,
  gate: { gateId: "gate", candidateDigest: "patch", evidenceDigest: "checks" },
  candidate: { digest: "patch" },
};
test("factory and threshold diffs distinguish headers, context and signed edits", () => {
  const diff = [
    "--- a/factory.yaml",
    "+++ b/factory.yaml",
    "@@ -6,3 +6,3 @@",
    "     type: codex",
    "-    model: old",
    "-    reasoningLevel: medium",
    "+    model: new",
    "+    reasoningLevel: high",
    "@@ -15 +15 @@",
    "--- removed content",
    "+++ added content",
    "\\ No newline at end of file",
  ].join("\n");
  const rows = diffModel.unifiedRows(diff);
  assert.equal(rows.map((row: { line: string }) => row.line).join("\n"), diff);
  assert.deepEqual(
    rows.map((row: { kind: string }) => row.kind),
    [
      "header",
      "header",
      "hunk",
      "context",
      "removed",
      "removed",
      "added",
      "added",
      "hunk",
      "removed",
      "added",
      "context",
    ],
  );
  assert.equal(
    diffModel.unifiedRows(
      "--- /dev/null\n+++ b/skill.md\n@@ -0,0 +1 @@\n+new",
    )[3].kind,
    "added",
  );
  assert.equal(
    diffModel.unifiedRows(
      "--- a/skill.md\n+++ /dev/null\n@@ -1 +0,0 @@\n-old",
    )[3].kind,
    "removed",
  );
  assert.deepEqual(diffModel.unifiedRows("not a diff\n+ output"), []);
});
test("instruction comparisons keep both complete versions with unchanged lines neutral", () => {
  const patch = {
    before: "Title\nOld rule\nKeep this\nRemove this\nEnd\n",
    after: "Title\nNew rule\nAnother rule\nKeep this\nEnd\n",
  };
  const rows = diffModel.instructionRows(patch);
  for (const key of ["before", "after"] as const)
    assert.equal(
      rows[key].map((row: { line: string }) => row.line.slice(1)).join("\n"),
      patch[key],
    );
  assert.deepEqual(
    rows.before.map((row: { kind: string }) => row.kind),
    ["context", "removed", "context", "removed", "context", "context"],
  );
  assert.deepEqual(
    rows.after.map((row: { kind: string }) => row.kind),
    ["context", "added", "added", "context", "context", "context"],
  );
  assert.equal(rows.before[1].line, "-Old rule");
  assert.equal(rows.after[1].line, "+New rule");
  const appended = diffModel.instructionRows({
    before: "original",
    after: "original\n+literal",
  });
  assert.deepEqual(appended.after[1], { kind: "added", line: "++literal" });
});
test("patch view groups paths with spaces, counts only hunk edits and falls back to the full diff", () => {
  const source = [
    "diff --git a/src/save file.js b/src/save file.js",
    "index 123..456 100644",
    "--- a/src/save file.js",
    "+++ b/src/save file.js",
    "@@ -1 +1 @@",
    "-before",
    "+after",
    "@@ -8 +8 @@",
    "+diff --git a/b b/b",
    " plain context",
  ].join("\n");
  const created = [
    "diff --git a/retry.test.js b/retry.test.js",
    "new file mode 100644",
    "--- /dev/null",
    "+++ b/retry.test.js",
    "@@ -0,0 +1 @@",
    "+test()",
  ].join("\n");
  const files = diffModel.patchFiles(source + "\n" + created);
  assert.equal(files.length, 2);
  assert.equal(files[0].name, "src/save file.js");
  assert.equal(files[0].added, 2);
  assert.equal(files[0].removed, 1);
  assert.equal(files[1].created, true);
  const assets = diffModel.patchFiles(
    source +
      "\ndiff --git a/card.png b/card.png\nnew file mode 100644\nindex 0..1\nBinary file changed. Content not shown.\n",
  );
  assert.equal(assets.length, 2);
  assert.equal(assets[1].binary, true);
  assert.equal(assets[1].created, true);
  assert.deepEqual(
    files[0].rows.map((row: { kind: string }) => row.kind),
    [
      "header",
      "header",
      "header",
      "header",
      "hunk",
      "removed",
      "added",
      "hunk",
      "added",
      "context",
    ],
  );
  const view = runModel.runView({
    candidate: { diff: source + "\n" + created },
  });
  assert.deepEqual(
    view.rows.map((row: { line: string }) => row.line).join("\n"),
    source + "\n" + created,
  );
  assert.deepEqual(
    diffModel.patchFiles(
      source + "\ndiff --git a/icon b/icon\nGIT binary patch",
    ),
    [],
  );
  assert.deepEqual(diffModel.patchFiles("unknown"), []);
});
test("large README deletions keep their colors without treating file headers as edits", () => {
  const lines = [
    "--- text",
    ...Array.from(
      { length: 449 },
      (_, i) => "-Paragraph " + i + " from the previous document.",
    ),
  ];
  const diff = [
    "diff --git a/README.md b/README.md",
    "--- a/README.md",
    "+++ b/README.md",
    "@@ -1,450 +0,0 @@",
    ...lines,
  ].join("\n");
  const view = runModel.runView({ candidate: { diff } });
  assert.equal(view.files[0].removed, 450);
  assert.equal(view.rows[1].kind, "header");
  assert.equal(view.rows[2].kind, "header");
  assert.equal(view.rows[3].kind, "hunk");
  assert.ok(
    view.rows.slice(4).every((row: { kind: string }) => row.kind === "removed"),
  );
  const blocks = diffModel.patchBlocks(view.rows);
  assert.equal(
    blocks.map((block: { value: string }) => block.value).join("\n"),
    diff,
  );
  const file = view.files[0];
  const visible = diffModel.patchBlocks(file.rows, file.hunk);
  assert.equal(visible[0].kind, "hunk");
  assert.ok(
    visible
      .slice(1)
      .every((block: { kind: string }) => block.kind === "removed"),
  );
  assert.equal(
    visible
      .slice(1)
      .map((block: { value: string }) => block.value)
      .join("\n"),
    lines.join("\n"),
  );
});
test("the review footer identifies failed tests even when the reviewer found no blockers", () => {
  const run = {
    ...reviewRun,
    canAccept: false,
    check: { exit: 1 },
    review: { findings: [] },
  };
  assert.equal(runModel.canDecide(run, "accept"), false);
  assert.equal(runModel.acceptanceBlocker(run), "Tests failed");
  assert.equal(
    runModel.acceptanceBlocker({
      ...run,
      issue: "Pinned factory is unavailable.",
    }),
    "Pinned factory is unavailable.",
  );
  assert.equal(
    runModel.acceptanceBlocker({
      ...run,
      check: { exit: 0 },
      review: { findings: [{ severity: "blocking" }] },
    }),
    "1 blocking finding",
  );
  assert.equal(
    runModel.acceptanceBlocker({ ...run, check: { exit: 0 } }),
    null,
  );
});
test("owner controls respect the server verdict, exhaustion and missing evidence", () => {
  assert.ok(runModel.canDecide(reviewRun, "accept"));
  assert.ok(runModel.canDecide(reviewRun, "rework"));
  for (const change of [
    { canAccept: false },
    { state: "accepted" },
    { issue: "Unavailable" },
    { gate: null },
    { candidate: { digest: "new" } },
  ])
    assert.ok(!runModel.canDecide({ ...reviewRun, ...change }, "accept"));
  const exhausted = { ...reviewRun, state: "exhausted" };
  assert.ok(!runModel.canDecide(exhausted, "rework"));
  assert.ok(runModel.canDecide(exhausted, "discard"));
  assert.ok(!runModel.canDecide({ ...reviewRun, issue: "Missing" }, "rework"));
  assert.ok(runModel.canDecide({ ...reviewRun, issue: "Missing" }, "discard"));
  assert.deepEqual(runModel.checkSummary({}), []);
  const statuses = runModel.checkSummary({
    regression: { exit: 1 },
    check: { exit: 1 },
    review: { findings: [{ severity: "blocking" }] },
  });
  assert.deepEqual(
    statuses.map((item: { ok: boolean }) => item.ok),
    [true, false, false],
  );
  assert.equal(statuses[2].title, "1 blocking finding");
});
test("workflow names the assigned workers and exposes only configured scoring controls", () => {
  const stages = ["planner", "implementer", "inspector"].map((worker) => ({
    worker,
  }));
  assert.deepEqual(model.workflowSections({ stages }), [
    [4, "Defaults", "Model, attempts & skills"],
    [0, "Scope", "planner"],
    [1, "Build", "implementer"],
    [2, "Review", "inspector"],
    [3, "Owner & scoring", "Approval & threshold"],
  ]);
  assert.match(
    model
      .workflowSections({ stages, scorer: "scorers/delivery/scorer.md" })
      .at(-1)[2],
    /rubric/,
  );
});
test("factory navigation groups definitions without changing source indices", () => {
  const paths = [
    "workers/reviewer/worker.md",
    "workers/builder/skills/retry/SKILL.md",
    "scorers/delivery/scorer.md",
    "factory.yaml",
    null,
    "skills/retry/SKILL.md",
    "workers/builder/worker.md",
    "stages/implement.md",
    "custom/prompt.md",
  ];
  const groups = model.fileGroups(paths);
  assert.deepEqual(
    groups.map(([name]: [string]) => name),
    [
      "",
      "Stage prompts",
      "Worker instructions",
      "Shared skills",
      "Scoring rubrics",
      "Other files",
    ],
  );
  assert.deepEqual(
    groups[2][1].map((item: { index: number }) => item.index),
    [6, 1, 0],
  );
  assert.equal(groups[2][1][1].nested, true);
  for (const [, items] of groups)
    for (const item of items) assert.equal(item.path, paths[item.index]);
  assert.equal(model.fileGroups(["factory.yaml"]).length, 1);
});
test("space binding excludes inactive tabs, empty folders and remote projects", () => {
  const active = {
    id: "s1",
    active: true,
    folder: "/local",
    tabs: [{ id: "t1", active: true }],
  };
  const focus = { space: "s2", tab: "t2", cwd: "/other" };
  const first = model.context([active], focus, []);
  assert.equal(first.cwd, "/local");
  const pane = { tab: "t1", focused: true, cwd: "/pane" };
  assert.equal(model.context([active], focus, [pane]).cwd, "/pane");
  assert.equal(
    model.context([active], { space: "s1", tab: "t1", cwd: "/focused" }, [pane])
      .cwd,
    "/focused",
  );
  assert.equal(model.context([{ ...active, folder: "" }], focus, []).cwd, "");
  assert.equal(
    model.context([{ ...active, machine: "work" }], focus, []).cwd,
    "",
  );
  assert.notEqual(
    first.key,
    model.context([{ ...active, id: "s2" }], focus, []).key,
  );
});
test("inbox orders inspection before older gates, terminal links verify the execution", () => {
  const runs = ["await_owner", "accepted", "inspection", "await_owner"].map(
    (state, i) => ({ state, updated: String(4 - i) }),
  );
  assert.deepEqual(model.inbox(runs), [runs[2], runs[3], runs[0]]);
  const event = { terminal: "t1", executionId: "worker" };
  assert.ok(!model.terminalFor(event, []));
  assert.ok(
    !model.terminalFor(event, [
      { address: "t1", labels: { "factory.execution": "old" } },
    ]),
  );
  assert.ok(
    model.terminalFor(event, [
      { address: "t1", labels: { "factory.execution": "worker" } },
    ]),
  );
  const name = "folder/" + "a".repeat(220) + ".test.mjs";
  const chunks = model.chunkLines(name, 32);
  assert.equal(chunks.join(""), name);
  assert.ok(chunks.every((part: string) => part.length <= 32));
});
test("Work counts both kinds of approval once and separates active and recent deliveries", () => {
  const runs = [
    "inspection",
    "await_owner",
    "exhausted",
    "running",
    "canceling",
    "failed",
    "accepted",
    "discarded",
    "canceled",
  ].map((state, i) => ({ state, updated: String(10 - i) }));
  const changes = [{ kind: "threshold" }, { kind: "benchmark" }];
  const work = model.overview({ runs, changes });
  assert.equal(work.count, 5);
  assert.deepEqual(work.decisions, runs.slice(0, 3));
  assert.deepEqual(work.running, runs.slice(3, 5));
  assert.deepEqual(work.recent, runs.slice(5, 8));
  assert.equal(model.overview({ runs: [], changes: null }).count, null);
  assert.equal(model.overview({ runs: [], changes: [] }).count, 0);
});
test("a Work review requires the same change and exact comparison after refresh", () => {
  const change = { kind: "threshold", id: "first", comparison: "paired" };
  const data = { changes: [change] };
  assert.ok(model.currentChange(data, { ...change }));
  for (const edit of [
    { id: "second" },
    { comparison: "old" },
    { kind: "benchmark" },
  ])
    assert.equal(model.currentChange(data, { ...change, ...edit }), false);
  assert.equal(model.currentChange({ changes: null }, change), false);
  assert.equal(model.currentChange({ changes: [] }, change), false);
});
test("Start run needs only a description and acceptance with the default settings", () => {
  const task = {
    task: "Clear README",
    acceptance: "README is empty",
    seconds: 90,
  };
  assert.equal(model.draftIssue({ task, taskType: "Documentation" }), "");
  assert.equal(model.intakeAction({}, {}), "Start run");
  assert.equal(model.intakeAction({}, { pending: true }), "Starting…");
});
test("the panel CLI refuses a checkout without a commit and keeps a private compile cache", (t) => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "hf-cli-")));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const project = join(dir, "empty"),
    home = join(dir, "data");
  mkdirSync(project);
  git(project, "init", "-q");
  const run = spawnSync(
    process.execPath,
    [join(process.cwd(), "src/cli.ts"), "panel", "snapshot"],
    { cwd: project, env: { ...process.env, SHEEP_FACTORY_HOME: home } },
  );
  const reply = JSON.parse(run.stdout.toString());
  assert.equal(reply.ok, false);
  assert.match(reply.error.message, /Git checkout with a commit/);
  const cache = statSync(join(home, "compile-cache"));
  assert.ok(cache.isDirectory());
  assert.equal(cache.mode & 0o777, 0o700);
});
test("panel binds an imported revision only in the selected project and preserves source errors", (t) => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "hf-bind-"))),
    cwd = process.cwd();
  const project = join(dir, "checkout"),
    home = join(dir, "data");
  seed(project);
  const source = resolveFactory("examples/reminders");
  process.chdir(project);
  t.after(() => {
    process.chdir(cwd);
    rmSync(dir, { recursive: true, force: true });
  });
  const store = new Store(home);
  const request = {
    version: 1,
    projectId: store.projectId,
    directory: join(project, ".factory"),
  };
  store.close();
  const { core } = localCore();
  const snapshot = () => panelCommand(home, core, "snapshot").result;
  const send = (values: object) => {
    const { token, path } = panelCommand(home, core, "prepare").result;
    writeFileSync(path, JSON.stringify(values));
    return panelCommand(home, core, "send", token);
  };
  const head = git(project, "rev-parse", "HEAD");
  assert.equal(snapshot().base, head);
  assert.equal(snapshot().dirty, false);
  writeFileSync(join(project, "untracked.txt"), "new");
  assert.equal(snapshot().dirty, true, "Report untracked files as changes");
  rmSync(join(project, "untracked.txt"));
  cpSync(join(cwd, "examples/reminders"), request.directory, {
    recursive: true,
  });
  const left = panelCommand(home, core, "prepare").result;
  const kept = panelCommand(home, core, "prepare").result;
  const hours = (Date.now() - 2 * 60 * 60 * 1000) / 1000;
  utimesSync(dirname(left.path), hours, hours);
  panelCommand(home, core, "prepare");
  assert.ok(
    !existsSync(dirname(left.path)) && existsSync(dirname(kept.path)),
    "Remove only request directories unused for an hour",
  );
  const checked = send({
    ...request,
    command: "previewImport",
    requestId: "preview",
  });
  assert.deepEqual(checked.result, {
    revision: source.revision,
    valid: true,
    executable: true,
    diagnostics: [],
    workers: 3,
    prompts: 1,
    checks: ["node --test"],
  });
  assert.equal(snapshot().revisions.length, 0);
  const stale = send({
    ...request,
    command: "import",
    requestId: "stale",
    revision: "obsolete",
  });
  assert.match(stale.error!.message, /factory changed/);
  assert.equal(snapshot().revisions.length, 0);
  const imported = send({
    ...request,
    command: "import",
    requestId: "save",
    revision: checked.result.revision,
  }).result;
  const first = snapshot();
  const sourceView = panelCommand(
    home,
    core,
    "source",
    imported.revision + "-0",
  ).result;
  assert.equal(sourceView.projectId, first.projectId);
  assert.ok(sourceView.content);
  assert.equal(sourceView.revision, imported.revision);
  const preview = panelCommand(home, core, "blueprint").result.graph;
  assert.equal(preview.stages[0].promptSource, "factory.yaml");
  assert.equal(preview.stages[0].skills.retry, "skills/retry/SKILL.md");
  const builder = preview.stages[1];
  assert.equal(builder.promptSource, "stages/implement.md");
  assert.equal(builder.outputs, "Patch and reproduction steps.");
  assert.equal(builder.workerSource, "workers/builder/worker.md");
  assert.equal(builder.reasoning, "medium");
  assert.equal(builder.skills.retry, "workers/builder/skills/retry/SKILL.md");
  assert.equal(preview.scorer.source, "scorers/delivery/scorer.md");
  assert.equal(preview.settings.shadowThreshold, 8.8);
  assert.equal(preview.stages[2].to[0].stage, "implement");
  const prompt = panelCommand(
    home,
    core,
    "source",
    preview.revision + "-" + preview.sources.indexOf(builder.promptSource),
  ).result;
  assert.equal(prompt.content, builder.prompt);
  assert.equal(
    panelCommand(home, core, "source", preview.revision + "-9999").ok,
    false,
  );
  const invalid = send({
    version: 1,
    projectId: first.projectId,
    command: "import",
    directory: project,
    requestId: "bad",
  });
  assert.equal(invalid.ok, false);
  assert.match(invalid.error!.message, /factory.yaml/);
  assert.equal(first.activeRevision, null);
  assert.equal(first.graph.stages.length, 3);
  const bind = {
    command: "bind",
    requestId: "select",
    version: 1,
    projectId: first.projectId,
    revision: imported.revision,
  };
  assert.equal(send({ ...bind, projectId: "other" }).error?.code, "forbidden");
  assert.equal(send({ ...bind, actor: "admin" }).error?.code, "invalid");
  assert.ok(send(bind).ok);
  assert.equal(send(bind).result.generation, 1);
  assert.equal(snapshot().activeRevision, imported.revision);
  rmSync(join(home, "objects", imported.revision));
  assert.match(snapshot().diagnostic, /missing/);
});

// Exercise the actual view controller with delayed Desktop calls. Native
// rendering and Core dispatch have separate machine-level suites.
test("pending clicks, stale responses, reconnect and a space switch preserve the intended run", async (t) => {
  let folder = "/first",
    disconnected = false,
    posted = 0;
  let setupMode = false,
    saved = false;
  let pendingRequest: Record<string, unknown> = {};
  let release: ((result: object) => void) | null = null;
  const saves: Record<string, unknown>[] = [];
  const sends: string[] = [];
  const requests: string[] = [];
  const calls: string[] = [];
  let scheduled = false;
  let enabled = false;
  const host = {
    shared: new Map<string, unknown>(),
    tab: false,
    context: () => folder,
    write: async (_path: string, payload: string) => {
      pendingRequest = JSON.parse(payload);
    },
    async exec(_cmd: string, argv: string[], options: { cwd: string }) {
      if (argv[2] === "send") sends.push(options.cwd);
      if (disconnected) throw Error("offline");
      const action = argv[2];
      calls.push(action!);
      if (action !== "prepare" && action !== "pages") requests.push(action!);
      let result: object = {
        projectId: options.cwd,
        ...(action === "improve" && { improve: changeFixture().improve }),
        changes: [
          { kind: "threshold", id: "raise", comparison: "pair" },
          { kind: "benchmark", id: "test", comparison: "report" },
        ],
        runs: [],
        scheduleCounts: { total: scheduled ? 1 : 0, enabled: enabled ? 1 : 0 },
        generation: 1,
        activeRevision: setupMode ? null : "rev",
        root: options.cwd,
        revisions:
          saved && options.cwd === "/second" ? [{ digest: "saved" }] : [],
        base: "base",
        refreshed: "now",
      };
      if (action === "schedules") {
        result = {
          projectId: options.cwd,
          root: options.cwd,
          generation: 1,
          activeRevision: "rev",
          schedules: scheduled ? [{ id: "daily", enabled }] : [],
        };
      }
      if (action === "projects")
        Object.assign(result, {
          directory: {
            projects: ["/first", "/elsewhere"].map((root) => ({
              projectId: root,
              root,
              available: true,
            })),
            destinations: [
              {
                name: "box",
                projectId: "/first",
                snapshot: { machine: "other", identity: "remote" },
              },
            ],
          },
        });
      if (action === "blueprint")
        Object.assign(result, {
          graph: {
            revision: argv[3] || (setupMode ? "saved" : "rev"),
            sources: ["factory.yaml", "worker.md"],
            ready: true,
          },
        });
      if (action === "source")
        result =
          argv[3] === "rev-0"
            ? {
                projectId: options.cwd,
                revision: "rev",
                path: "factory.yaml",
                content: "name: Current",
              }
            : {
                projectId: options.cwd,
                revision: "saved",
                path: "worker.md",
                content: "fixed instructions",
              };
      if (action === "prepare") result = { path: "request", token: "test" };
      if (action === "send" && pendingRequest.command === "visualFactory") {
        const { requestId } = pendingRequest;
        return new Promise((resolve) => {
          release = (result: object) =>
            resolve({
              code: 0,
              stdout: JSON.stringify({ ok: true, requestId, result }),
            });
        });
      }
      if (action === "send" && pendingRequest.command === "autosaveFactory") {
        saves.push(pendingRequest);
        return {
          code: 0,
          stdout: JSON.stringify({
            ok: true,
            requestId: pendingRequest.requestId,
            result: { token: "token-" + saves.length },
          }),
        };
      }
      if (action === "send") {
        if (pendingRequest.command === "remoteRefresh")
          return {
            code: 0,
            stdout: JSON.stringify({
              ok: true,
              requestId: pendingRequest.requestId,
              result: { offline: [], unchecked: [], queue: [] },
            }),
          };
        if (pendingRequest.command === "configureRunner")
          return {
            code: 0,
            stdout: JSON.stringify({
              ok: false,
              error: {
                code: "unavailable",
                message: "Destination unavailable.",
              },
            }),
          };
        if (pendingRequest.command === "preflight") {
          return {
            code: 0,
            stdout: JSON.stringify({
              ok: true,
              requestId: pendingRequest.requestId,
              result: {
                projectId: options.cwd,
                generation: 1,
                next: ["one", "two", "three"],
                base: "base",
                revision: "rev",
              },
            }),
          };
        }
        if (pendingRequest.command === "previewImport")
          return {
            code: 0,
            stdout: JSON.stringify({
              ok: true,
              requestId: pendingRequest.requestId,
              result: {
                revision: "saved",
                workers: 3,
                prompts: 1,
                checks: ["node --test"],
              },
            }),
          };
        posted++;
        if (setupMode) saved = true;
        if (setupMode)
          return {
            code: 0,
            stdout: JSON.stringify({
              ok: true,
              requestId: pendingRequest.requestId,
              result: { revision: "saved" },
            }),
          };
        return {
          code: 0,
          stdout: JSON.stringify({
            ok: false,
            error: { code: "stale", message: "Gate changed" },
          }),
        };
      }
      return { code: 0, stdout: JSON.stringify({ ok: true, result }) };
    },
  };
  const modules: Record<string, string> = {
    "gpui-kit":
      "export const svg=()=>{},image=svg;export class View{};export const div=()=>{};",
    "gpui-base": `const field={new:({value=""})=>({value:()=>value,set_value:v=>value=v,set_auto_grow(min,max){this.rows=[min,max]},focus:()=>{},on:()=>{}})};
   export {field as InputState,field as TextareaState,field as EditorState};
    export const Scrollbar={};
    export const ScrollHandle={new:()=>({scroll_to_item(index){this.index=index}})};
   export const Button={},Popover={},Textarea={},Input={},Editor={},TextView={},v_flex=()=>{},h_flex=()=>{};`,
    herdr: `const host=globalThis.__factoryTest; export const settings=()=>({dark:true}),appHome=()=>"/home",props=()=>null,shared=k=>host.shared.get(k),setShared=(k,v)=>host.shared.set(k,v),pickFolder=()=>"/folder",exec=host.exec,writeTextFile=host.write,checking=()=>false,spaces=()=>[{active:true,id:host.context(),folder:host.context(),tabs:host.tab?[{id:"tab",active:true}]:[]}],focused=()=>null,panes=()=>host.tab?[{tab:"tab",pane:"pane",mod:"sheep-factory"}]:[],theme=()=>{},run=()=>{},terminals=()=>[];`,
  };
  Object.assign(globalThis, { __factoryTest: host });
  const hooks = registerHooks({
    resolve(spec, ctx, next) {
      if (spec === "./config.js" && ctx.parentURL?.endsWith("/mod/bridge.js"))
        return {
          shortCircuit: true,
          url: 'data:text/javascript,export const node="/fixture/node", cli="/fixture/cli.ts";',
        };
      if (Object.hasOwn(modules, spec))
        return {
          shortCircuit: true,
          url: "data:text/javascript," + encodeURIComponent(modules[spec]!),
        };
      return next(spec, ctx);
    },
  });
  t.after(() => {
    hooks.deregister();
    Reflect.deleteProperty(globalThis, "__factoryTest");
  });
  const { default: Panel } = await import(
    new URL("../../mod/main.js", import.meta.url).href
  );
  await t.test(
    "comparison keys submit only a fresh review and preserve earlier file choices",
    () => {
      const panel = new Panel();
      const requests: object[] = [];
      const context = { notify() {}, stop_propagation() {} };
      const conflicts = ["a", "b", "c"].map((path) => ({
        path,
        disk: "new" as string | null,
        draft: "editing" as string | null,
        canReplace: true,
        combined: "both",
      }));
      const review = () => ({
        input: { mode: "edit" },
        repository: { conflicts, fingerprint: "disk-snapshot" },
      });
      panel.state = { data: {}, online: true, factoryReview: review() };
      panel.sync = () => false;
      panel.submit = (_: object, request: object) => requests.push(request);
      const press = (key: string) => panel.keyboard(context, key);
      const expected = (choices: object) => ({
        mode: "edit",
        command: "reviewFactory",
        resolution: { fingerprint: "disk-snapshot", choices },
      });
      for (const key of ["cmd-1", "cmd-2", "cmd-3", "cmd-4"]) press(key);
      assert.equal(panel.state.factoryReview.index, undefined);
      panel.state.pending = true;
      press("cmd-shift-enter");
      panel.state.pending = false;
      panel.state.drawer = true;
      press("cmd-shift-enter");
      panel.state.drawer = false;
      assert.equal(requests.length, 0);
      press("cmd-shift-enter");
      assert.deepEqual(
        requests.pop(),
        expected({ a: "disk", b: "disk", c: "disk" }),
      );
      panel.state.factoryReview = review();
      press("cmd-e");
      press("cmd-shift-enter");
      assert.deepEqual(
        requests.pop(),
        expected({ a: "draft", b: "disk", c: "disk" }),
      );
      panel.state.factoryReview = review();
      conflicts[1]!.disk = null;
      press("cmd-shift-enter");
      press("cmd-enter");
      press("cmd-enter");
      assert.equal(panel.state.factoryReview.index, 1);
      press("cmd-e");
      press("cmd-shift-c");
      assert.deepEqual(
        requests.pop(),
        expected({ a: "disk", b: "draft", c: "combine" }),
      );
      panel.state.factoryReview = review();
      conflicts[0]!.draft = null;
      press("cmd-e");
      assert.equal(panel.state.factoryReview.index, undefined);
      press("cmd-backspace");
      assert.equal(panel.state.factoryReview.index, 1);
      press("escape");
      assert.equal(panel.state.factoryReview, null);
      assert.equal(requests.length, 0);
    },
  );
  const view = new Panel();
  const jobs: Promise<void>[] = [];
  let tick: () => void;
  const cx = {
    spawn: (job: (ctx: unknown) => Promise<void>) => jobs.push(job(cx)),
    focus_handle: () => ({ focus() {} }),
    bind_keys(bindings: { keystroke: string; context: string }[]) {
      // A wrapper-only binding loses to the native editor's own shortcuts.
      for (const key of ["enter", "tab", "up", "down"]) {
        const binding = bindings.find((b) => b.keystroke === key);
        assert.ok(binding);
        assert.match(binding.context, /FactoryChoices > /);
        assert.doesNotMatch(binding.context, /FactoryPopup|FactoryYaml/);
      }
      assert.ok(bindings.every(({ context }) => context));
      return bindings.length;
    },
    notify() {},
    stop_propagation() {},
    timer: {
      every(interval: number, check: (context: unknown) => void) {
        // 500 ms drives polling and autosave; 200 ms follows the editor caret.
        assert.ok(interval === 500 || interval === 200, String(interval));
        if (interval === 500) tick = () => check(cx);
      },
    },
  };
  const settle = async () => {
    while (jobs.length) await jobs.shift();
  };
  view.init(null, cx);
  await settle();
  assert.equal(view.state.page, "Work");
  assert.equal(view.state.data.root, "/first");
  assert.equal(posted, 0);
  view.keyboard(cx, "cmd-alt-3");
  await settle();
  assert.equal(view.state.page, "Improve");
  view.keyboard(cx, "cmd-alt-2");
  await settle();
  assert.equal(view.state.page, "Blueprint");
  view.state.stageIndex = 1;
  view.showYaml(cx);
  await settle();
  assert.equal(view.state.source.path, "factory.yaml");
  assert.equal(view.source.value(), "name: Current");
  view.back(cx);
  assert.equal(view.state.stageIndex, 1);
  view.navigate(cx, "Revisions");
  await settle();
  view.showYaml(cx);
  await settle();
  assert.equal(view.state.source.path, "factory.yaml");
  view.back(cx);
  view.state.stageIndex = 2;
  view.navigate(cx, "Machines");
  await settle();
  const machinePicker = view.state.picker;
  assert.ok(machinePicker.machines);
  const box = machinePicker.data.directory.destinations[0];
  assert.equal(machinePicker.choice, projectModel.destinationKey(box));
  view.submit(cx, { command: "configureRunner", name: "unreachable" });
  await settle();
  assert.equal(view.state.notice, "Destination unavailable.");
  assert.equal(view.state.online, true);
  assert.equal(view.state.picker, machinePicker);
  view.submit(cx, { command: "counts", value: "on" });
  assert.equal(view.state.pending, false);
  view.showRemote(cx, box);
  view.submit(cx, { command: "linkMachine", name: "box" });
  assert.equal(view.state.pending, false);
  view.keyboard(cx, "escape");
  assert.equal(view.state.picker.remote, null);
  view.keyboard(cx, "escape");
  await settle();
  assert.equal(view.state.picker, null);
  assert.equal(view.state.page, "Blueprint");
  view.keyboard(cx, "cmd-k");
  await settle();
  view.submit(cx, { command: "counts", value: "on" });
  assert.equal(
    view.state.pending,
    false,
    "The project switcher cannot change privacy settings",
  );
  view.search.set_value("box");
  view.openMatch(cx);
  assert.ok(view.state.picker.remote);
  view.keyboard(cx, "cmd-shift-n");
  view.keyboard(cx, "cmd-alt-1");
  view.submit(cx, { command: "counts", value: "on" });
  view.submit(cx, { command: "approve" });
  assert.equal(posted, 0);
  assert.equal(view.state.page, "Blueprint");
  assert.ok(!view.state.pending);
  view.keyboard(cx, "cmd-r");
  await settle();
  assert.equal(requests.at(-1), "projects");
  view.keyboard(cx, "escape");
  assert.ok(!view.state.picker.remote);
  assert.equal(view.search.value(), "box");
  view.search.set_value("elsewhere");
  view.openMatch(cx);
  await settle();
  assert.equal(view.state.online, true);
  assert.equal(view.state.data.root, "/elsewhere");
  view.keyboard(cx, "cmd-shift-n");
  await settle();
  view.draft.task.set_value("Local draft");
  view.keyboard(cx, "cmd-enter");
  assert.equal(view.armed, undefined);
  view.state.notice = "Check draft paths";
  view.keyboard(cx, "cmd-k");
  await settle();
  assert.equal(view.state.notice, "");
  view.keyboard(cx, "cmd-alt-b");
  await settle();
  assert.equal(view.draft.task.value(), "Local draft");
  assert.equal(view.state.notice, "Check draft paths");
  view.keyboard(cx, "cmd-k");
  await settle();
  view.search.set_value("first");
  view.openMatch(cx);
  await settle();
  assert.equal(view.state.online, true);
  assert.equal(view.draft, null);
  await settle();
  assert.equal(view.state.page, "Blueprint");
  assert.equal(view.state.stageIndex, 2);
  view.keyboard(cx, "cmd-alt-1");
  await settle();
  assert.equal(view.state.page, "Work");
  let focus = false;
  view.rowFocus.set("recent", {
    focus: () => {
      focus = true;
    },
  });
  view.state.selected = "recent";
  view.state.data.detail = reviewRun;
  view.updateRun(reviewRun);
  view.keyboard(cx, "cmd-e");
  assert.equal(view.run.action, "rework");
  view.keyboard(cx, "cmd-enter");
  assert.equal(view.armed, undefined);
  view.dismissDecision(cx);
  view.keyboard(cx, "cmd-backspace");
  assert.equal(view.run.action, "discard");
  const formDecisions: string[] = [];
  const submit = view.decide;
  view.decide = (_cx: object, _r: object, action: string) => {
    formDecisions.push(action);
  };
  view.keyboard(cx, "cmd-enter");
  assert.deepEqual(formDecisions, []);
  view.reason.set_value("Will try again");
  view.keyboard(cx, "cmd-enter");
  assert.deepEqual(formDecisions, ["discard"]);
  view.keyboard(cx, "escape");
  assert.equal(view.run.action, null);
  assert.equal(view.state.selected, "recent");
  view.run.action = "accept";
  view.keyboard(cx, "cmd-enter");
  assert.deepEqual(formDecisions, ["discard"]);
  view.keyboard(cx, "cmd-enter");
  assert.deepEqual(formDecisions, ["discard", "accept"]);
  view.decide = submit;
  view.dismissDecision(cx);
  const decided: string[] = [];
  const decide = view.decide;
  view.decide = (_cx: object, _r: object, action: string) => {
    decided.push(action);
  };
  view.keyboard(cx, "cmd-enter");
  assert.deepEqual(decided, []);
  view.keyboard(cx, "escape");
  assert.equal(view.armed, null);
  assert.equal(view.state.selected, "recent");
  view.keyboard(cx, "cmd-enter");
  view.armed.until = 0;
  view.keyboard(cx, "cmd-enter");
  assert.deepEqual(decided, []);
  view.keyboard(cx, "cmd-enter");
  assert.deepEqual(decided, ["accept"]);
  view.decide = decide;
  const tab = view.run.tab;
  view.keyboard(cx, "cmd-2");
  assert.equal(view.run.tab, "timeline");
  view.keyboard(cx, "cmd-9");
  assert.equal(view.run.tab, "timeline");
  view.run.tab = tab;
  view.beginDecision(cx, reviewRun, "rework");
  view.reason.set_value("Please cover retries");
  view.updateRun({ ...reviewRun });
  assert.equal(view.reason.value(), "Please cover retries");
  view.run.reading = true;
  view.decide(cx, reviewRun, "rework");
  assert.equal(view.state.pending, false);
  view.keyboard(cx, "cmd-[");
  assert.equal(view.run.reading, false);
  assert.equal(view.reason.value(), "Please cover retries");
  view.decide(cx, reviewRun, "accept");
  view.keyboard(cx, "cmd-[");
  assert.equal(view.state.selected, "recent");
  assert.equal(view.run.action, null);
  view.state.online = false;
  view.decide(cx, reviewRun, "accept");
  assert.equal(view.run.action, null);
  view.state.online = true;
  view.run.tab = "history";
  view.decide(cx, reviewRun, "accept");
  view.run.tab = "patch";
  view.beginDecision(cx, reviewRun, "discard");
  view.decide(cx, reviewRun, "discard");
  assert.match(view.state.notice, /reason/);
  view.reason.set_value("Stale reason");
  view.state.data.detail = { ...reviewRun, version: 9 };
  view.updateRun(view.state.data.detail);
  assert.equal(view.reason.value(), "");
  assert.equal(view.run.action, null);
  view.decide(cx, reviewRun, "accept");
  assert.equal(view.state.pending, false);
  view.keyboard(cx, "cmd-[");
  await settle();
  assert.equal(view.state.selected, null);
  assert.ok(focus);
  assert.equal(view.state.page, "Work");
  view.openChange(cx, view.state.data.changes[0]);
  await settle();
  assert.equal(requests.at(-1), "improve");
  assert.equal(view.state.proposal, "raise");
  const actions = changeModel.changeActions(view.state);
  view.decideChange(cx, actions.key, "start");
  view.rejection.set_value(" ");
  view.decideChange(cx, actions.key, "reject");
  view.decideChange(cx, actions.key, "approve");
  assert.equal(view.state.pending, false);
  view.rejection.set_value("Reason");
  view.refresh(cx);
  await settle();
  assert.equal(view.rejection.value(), "Reason");
  view.state.comparison = "earlier";
  view.decideChange(cx, actions.key, "reject");
  view.refresh(cx);
  await settle();
  assert.equal(view.rejection.value(), "");
  assert.equal(view.state.rejecting, null);
  view.openQuality(cx, changeModel.selectedChange(view.state).quality);
  await settle();
  assert.equal(requests.at(-1), "quality");
  assert.deepEqual(view.filter, {
    cohort: "production",
    revision: "base",
    evaluator: "checks",
    taskType: "Fix",
  });
  view.state.metric = "falsePositives";
  view.navigate(cx, "Quality", "case");
  await settle();
  const first = {
    attempt: 1,
    gateId: "first",
    digest: "original",
    action: "rework",
  };
  const qualityRun = {
    runId: "case",
    state: "accepted",
    attempt: 2,
    candidate: { digest: "fixed" },
    quality: {
      gates: [first],
      evidence: [{ candidate: { digest: "original" } }],
    },
  };
  view.updateRun(qualityRun);
  assert.equal(view.run.tab, "history");
  assert.equal(view.state.expanded, "first");
  view.updateRun({
    ...qualityRun,
    attempt: 1,
    candidate: { digest: "original" },
  });
  assert.equal(view.run.tab, "patch");
  view.back(cx);
  await settle();
  assert.equal(view.state.page, "Quality");
  assert.equal(view.state.metric, "falsePositives");
  view.back(cx);
  assert.equal(view.state.metric, null);
  assert.equal(view.state.page, "Quality");
  view.back(cx);
  await settle();
  assert.equal(view.state.comparison, "earlier");
  assert.equal(view.state.review.comparison, "pair");
  view.navigate(cx, "Work", "case");
  await settle();
  assert.equal(requests.at(-1), "snapshot");
  view.back(cx);
  await settle();
  assert.equal(view.state.review.comparison, "pair");
  view.navigate(cx, "Projects");
  await settle();
  assert.equal(requests.at(-1), "projects");
  view.back(cx);
  await settle();
  assert.equal(view.state.review.comparison, "pair");
  view.keyboard(cx, "cmd-[");
  await settle();
  assert.equal(view.state.review, null);
  view.openChange(cx, view.state.data.changes[1]);
  await settle();
  assert.equal(view.state.benchmark, "test");
  assert.equal(view.state.proposal, null);
  view.back(cx);
  await settle();
  assert.equal(requests.at(-1), "snapshot");
  view.navigate(cx, "Schedules");
  assert.deepEqual(
    view.state.schedules,
    [],
    "No schedules is already known on the first frame",
  );
  await settle();
  assert.equal(requests.at(-1), "schedules");
  scheduled = true;
  view.navigate(cx, "Work");
  await settle();
  assert.equal(
    requests.at(-1),
    "schedules",
    "Warm a newly populated schedule list",
  );
  assert.equal(view.state.schedules[0].id, "daily");
  enabled = true;
  view.navigate(cx, "Schedules");
  assert.equal(view.state.loading, true);
  assert.equal(
    view.state.schedules[0].enabled,
    false,
    "Show the cached rows before the read finishes",
  );
  await settle();
  assert.equal(view.state.schedules[0].enabled, true);
  assert.equal(view.state.data.scheduleCounts.enabled, 1);
  assert.equal(
    view.state.data.changes.length,
    2,
    "Keep the Inbox during schedule-only reads",
  );
  assert.equal(view.state.data.runs.length, 0);
  view.navigate(cx, "Improve");
  await settle();
  const improve = view.state.data.improve;
  assert.ok(improve);
  view.navigate(cx, "Work");
  await settle();
  assert.equal(view.state.data.improve, undefined);
  view.navigate(cx, "Improve");
  assert.equal(view.state.loading, true);
  assert.equal(
    view.state.data.improve,
    improve,
    "Show the last page data before the read finishes",
  );
  await settle();
  assert.notEqual(view.state.data.improve, improve);
  view.navigate(cx, "Schedules");
  await settle();
  view.openSchedule(cx);
  await settle();
  assert.equal(view.state.page, "New run");
  assert.equal(view.draft.daily, true);
  view.back(cx);
  await settle();
  assert.equal(view.state.page, "Schedules");
  view.navigate(cx, "Schedules", "daily");
  await settle();
  assert.equal(requests.at(-1), "snapshot");
  view.back(cx);
  await settle();
  assert.equal(view.state.page, "Schedules");
  assert.equal(requests.at(-1), "schedules");
  disconnected = true;
  view.refresh(cx);
  await settle();
  assert.equal(view.state.online, false);
  assert.equal(view.state.schedules[0].id, "daily");
  disconnected = false;
  view.refresh(cx);
  await settle();
  assert.equal(view.state.online, true);
  view.navigate(cx, "Revisions");
  await settle();
  assert.equal(requests.at(-1), "revisions");
  assert.equal(posted, 0);
  view.navigate(cx, "New run");
  await settle();
  view.draft.daily = false;
  assert.deepEqual(view.draft.task.rows, [2, 8]);
  assert.deepEqual(view.draft.acceptance.rows, [2, 8]);
  view.draft.task.set_value("Preserve this task");
  view.launch(cx);
  assert.equal(view.draft.task.value(), "Preserve this task");
  assert.equal(posted, 0);
  view.draft.acceptance.set_value("No duplicate save");
  const action = () => model.intakeAction(view.draft, view.state);
  assert.equal(action(), "Start run");
  view.state.data.codex = false;
  view.launch(cx);
  assert.equal(view.state.notice, "Codex unavailable");
  assert.equal(view.draft.task.value(), "Preserve this task");
  assert.equal(view.state.pending, false);
  view.draft.daily = true;
  view.draft.scheduleName.set_value("daily");
  assert.equal(action(), "Review schedule →");
  const before = sends.length;
  view.launch(cx);
  view.launch(cx);
  assert.equal(action(), "Checking…");
  await settle();
  assert.equal(pendingRequest.command, "preflight");
  assert.equal(sends.length, before + 1);
  assert.equal(posted, 0);
  assert.equal(action(), "Save paused schedule");
  view.keyboard(cx, "cmd-[");
  assert.equal(view.state.preview, null);
  assert.equal(view.state.page, "New run");
  view.launch(cx);
  await settle();
  view.draft.acceptance.set_value("Edited since review");
  view.launch(cx);
  await settle();
  assert.equal(posted, 0);
  assert.equal(view.state.preview, null);
  const input = { command: "cancel", expectedVersion: 1, runId: "retry" };
  view.submit(cx, input);
  view.submit(cx, input);
  await settle();
  assert.equal(posted, 1);
  assert.match(view.state.notice, /Gate changed/);
  disconnected = true;
  view.refresh(cx);
  await settle();
  assert.equal(view.state.online, false);
  assert.equal(view.state.data.refreshed, "now");
  view.submit(cx, input);
  assert.equal(posted, 1);
  disconnected = false;
  view.lastRead = Date.now() - 13000;
  tick!();
  assert.equal(view.state.loading, false, "A poll leaves controls enabled");
  assert.equal(view.state.polling, true);
  tick!();
  await settle();
  assert.equal(view.state.polling, false);
  assert.equal(view.state.online, true);
  const submitted = calls.length;
  view.submit(cx, input);
  setupMode = true;
  scheduled = enabled = false;
  folder = "/second";
  tick!();
  assert.equal(
    view.state.schedules,
    undefined,
    "Never render the previous checkout's tasks",
  );
  await settle();
  assert.equal(posted, 2);
  assert.equal(sends.at(-1), "/first");
  const write = calls.slice(submitted);
  assert.ok(write.includes("send"));
  assert.ok(
    !write.slice(0, write.indexOf("send")).includes("prepare"),
    "A write reuses the directory allocated after the previous write",
  );
  assert.equal(view.state.data.projectId, "/second");
  assert.equal(view.state.online, true);
  assert.equal(view.state.notice, "");
  assert.equal(view.state.page, "Setup");
  assert.deepEqual(requests.slice(-3), ["improve", "harnesses", "models"]);
  assert.equal(view.state.catalog.source, "unavailable");
  const lookups = requests.filter((r) => r === "models").length;
  assert.equal(view.starter.name.value(), "second");
  view.setup(cx, "demo");
  assert.equal(view.state.setup, "demo");
  assert.equal(posted, 2);
  view.setup(cx, "create");
  assert.equal(view.starter.name.value(), "second");
  view.starter.attempts.set_value("0");
  assert.match(model.starterIssue(view.starter), /attempts/);
  view.starter.attempts.set_value("3");
  view.starter.threshold.set_value("11");
  assert.match(model.starterIssue(view.starter), /threshold/);
  view.starter.threshold.set_value("9.2");
  view.starter.reasoning.set_value("high");
  view.createFactory(cx);
  await settle();
  assert.equal(pendingRequest.command, "createFactory");
  assert.equal(pendingRequest.shadowThreshold, 9.2);
  assert.equal(pendingRequest.reasoning, "high");
  assert.equal(view.state.page, "Blueprint");
  assert.equal(requests.filter((r) => r === "models").length, lookups);
  assert.equal(view.state.revision, "saved");
  assert.equal(view.state.data.activeRevision, null);
  view.navigate(cx, "Setup");
  await settle();
  view.chooseFactory(cx);
  await settle();
  assert.equal(pendingRequest.command, "previewImport");
  assert.equal(view.state.setup, "import");
  assert.equal(view.state.importPreview.directory, "/folder");
  assert.equal(posted, 3);
  view.submit(cx, {
    command: "import",
    directory: "/folder",
    revision: view.state.importPreview.revision,
  });
  await settle();
  assert.equal(pendingRequest.command, "import");
  assert.equal(pendingRequest.directory, "/folder");
  assert.equal(view.state.page, "Blueprint");
  assert.equal(posted, 4);
  view.bindBlueprint(cx, "wrong");
  assert.equal(view.state.pending, false);
  view.state.stageIndex = 1;
  view.inspectSource(cx, "saved", 1);
  await settle();
  assert.equal(view.source.value(), "fixed instructions");
  assert.equal(view.state.source.loaded, true);
  view.keyboard(cx, "cmd-[");
  assert.equal(view.state.stageIndex, 1);
  assert.equal(view.state.source, null);
  view.inspectSource(cx, "saved", 0);
  await settle();
  assert.match(view.state.source.error, /changed/);
  assert.equal(view.state.online, true);
  view.back(cx);
  view.inspectSource(cx, "saved", 1);
  view.navigate(cx, "Blueprint", null, "new");
  await settle();
  assert.equal(view.state.source, null);
  assert.equal(view.state.stageIndex, 0);
  view.back(cx);
  await settle();
  assert.equal(view.state.page, "Revisions");
  view.navigate(cx, "Revisions", null, "saved");
  await settle();
  assert.equal(requests.at(-1), "blueprint");
  assert.equal(view.state.data.graph.revision, "saved");
  assert.ok(model.canGoBack(view.state));
  view.inspectSource(cx, "wrong", 1);
  assert.equal(view.state.source, null);
  view.inspectSource(cx, "saved", 1);
  await settle();
  assert.equal(view.state.source.loaded, true);
  view.back(cx);
  assert.equal(view.state.source, null);
  assert.equal(view.state.revision, "saved");
  view.back(cx);
  await settle();
  assert.equal(requests.at(-1), "revisions");
  assert.equal(view.state.revision, null);
  assert.equal(posted, 4);
  view.switchProject(cx, {
    available: true,
    root: "/third",
    projectId: "/third",
  });
  await settle();
  assert.equal(view.state.online, true);
  assert.equal(view.state.data.root, "/third");
  assert.equal(view.state.page, "Setup");
  assert.equal(view.draft, null);
  assert.equal(view.state.review, null);
  view.switchProject(cx, {
    available: true,
    root: "/moved",
    projectId: "/third",
  });
  await settle();
  assert.equal(view.state.online, false);
  assert.match(view.state.error, /Project moved/);
  assert.equal(view.state.data, null);
  view.back(cx);
  await settle();
  assert.equal(view.state.data.root, "/third");
  folder = "/first";
  view.sync(cx);
  folder = "/second";
  await settle();
  assert.equal(view.state.data.root, "/second");
  assert.equal(view.state.page, "Blueprint");
  assert.equal(view.state.data.graph.revision, "saved");
  assert.equal(posted, 4);
  setupMode = false;
  folder = "/fourth";
  tick!();
  await settle();
  view.navigate(cx, "New run");
  await settle();
  view.newDraft("workers");
  assert.equal(view.draft.adapter, "codex");
  view.draft.task.set_value("Fix save");
  view.draft.acceptance.set_value("One save");
  assert.equal(posted, 4);
  view.state.data.remoteRunners = [
    { name: "studio", snapshot: { capabilities: ["start"] } },
  ];
  view.state.page = "Work";
  const beforePoll = sends.length;
  view.pollRunners(cx);
  assert.equal(view.state.remotePoll, true);
  view.submit(cx, { command: "remoteRefresh" });
  view.state.page = "New run";
  view.draft.runner = "studio";
  view.launch(cx);
  await settle();
  assert.equal(sends.length, beforePoll + 1);
  assert.equal(pendingRequest.command, "remoteRefresh");
  assert.equal(view.state.remotePoll, false);
  view.state.data.remoteRunners = [];
  const initial = sends.length;
  view.draft.runner = "removed";
  view.launch(cx);
  assert.equal(view.draft.runner, "removed");
  assert.match(view.state.notice, /selected runner is unavailable/);
  assert.equal(sends.length, initial);
  assert.equal(view.draft.task.value(), "Fix save");
  view.draft.runner = undefined;
  view.launch(cx);
  assert.equal(action(), "Starting…");
  view.launch(cx);
  await settle();
  assert.equal(sends.length, initial + 1);
  assert.equal(pendingRequest.command, "start");
  assert.deepEqual(pendingRequest.task, {
    task: "Fix save",
    acceptance: "One save",
    seconds: 600,
  });
  assert.equal(posted, 5);

  const { editorReply } = await import(
    new URL("../../mod/views/factory-editor.js", import.meta.url).href
  );
  const opened = {
    source: "rev",
    token: null,
    projectId: folder,
    files: [{ path: "factory.yaml", content: "original" }],
    edits: [],
    form: { values: { name: "initial" }, skills: [], stages: [] },
  };
  view.state.page = "Blueprint";
  view.state.visualIndex = 4;
  editorReply(view, cx, { command: "openFactoryDraft" }, opened);
  const draft = view.factoryEdit;
  assert.deepEqual(draft.files[0].issues, [
    { line: 1, field: "/", message: "This value must be object." },
  ]);
  const name = draft.visual.inputs.name;
  name.set_value("first");
  tick!();
  assert.equal(draft.saving, undefined);
  tick!();
  assert.ok(draft.saving);
  name.set_value("latest");
  await settle();
  assert.equal(draft.visual.inputs.name, name);
  assert.equal(name.value(), "latest");
  assert.equal(draft.token, "token-2");
  assert.deepEqual(
    saves.map((save) => save.token),
    [null, "token-1"],
  );
  assert.deepEqual(saves[1]?.visual, {
    index: 4,
    changes: { name: "latest" },
    skills: [],
  });
  tick!();
  await settle();
  assert.equal(saves.length, 2);
  name.set_value("leaving");
  view.navigate(cx, "Work");
  await settle();
  assert.equal(saves.length, 3);
  assert.equal(saves[2]?.projectId, folder);
  assert.equal(view.state.page, "Work");
  assert.equal(view.state.editing, false);

  view.navigate(cx, "Blueprint");
  await settle();
  const editable = () =>
    Object.assign(view.state.data.graph, {
      stages: [{ name: "build", promptSource: "worker.md" }],
    });
  editable();
  view.editFactory(cx, null, 0);
  assert.equal(view.state.editing, true);
  view.validate(cx, {
    command: "visualFactory",
    next: "visual",
    edits: [],
    changes: {},
    skills: [],
  });
  const held = jobs.pop();
  view.navigate(cx, "Work");
  await settle();
  view.navigate(cx, "Blueprint");
  await settle();
  editable();
  view.editFactory(cx, null, 0);
  assert.equal(draft.validating, true);
  release!({ form: opened.form, edits: [] });
  await held;
  await settle();
  assert.equal(draft.validating, false);
  assert.equal(
    view.state.editing,
    true,
    "Opening the editor during a validation is kept",
  );

  const { chooseModel } = await import(
    new URL("../../mod/views/model-picker.js", import.meta.url).href
  );
  const { visualState, visualChanges } = await import(
    new URL("../../mod/views/visual-editor.js", import.meta.url).href
  );
  const editor = visualState(
    view,
    {
      skills: [],
      values: {
        model: "factory-model",
        reasoning: "medium",
        "1.model": "",
        "1.reasoning": "high",
        "1.fallback": "inherit",
      },
    },
    1,
  );
  const worker = editor.inputs["1.model"];
  const options = {
    reasoning: editor.inputs["1.reasoning"],
    fallback: editor.inputs["1.fallback"],
  };
  view.state.modelPicker = worker;
  view.modelSearch.set_value("other");
  view.keyboard(cx, "escape");
  assert.equal(view.state.modelPicker, null);
  assert.equal(view.state.editing, true);
  assert.deepEqual(visualChanges(editor).changes, {});
  view.state.modelPicker = worker;
  chooseModel(view, worker, "other", cx, options);
  assert.equal(view.state.modelPicker, worker);
  assert.deepEqual(visualChanges(editor).changes, { "1.model": "other" });
  chooseModel(view, worker, "", cx, options);
  assert.deepEqual(visualChanges(editor).changes, { "1.fallback": "codex" });
  chooseModel(view, worker, null, cx, options);
  assert.deepEqual(visualChanges(editor).changes, {});
  assert.equal(options.reasoning.value(), "high");
  await t.test(
    "a sheep click or alert protects answers and review input in a dedicated tab",
    async () => {
      const { routeKey, visibleKey } = await import(
        new URL("../../mod/space-model.js", import.meta.url).href
      );
      host.tab = true;
      const tab = new Panel();
      const target = { space: folder, root: folder, projectId: folder };
      tab.space = target;
      tab.visited = new Map();
      tab.factoryDrafts = new Map();
      tab.reset(tab.tabLocation());
      Object.assign(tab.state, {
        page: "Runs",
        selected: "old",
        data: { projectId: folder, activeRevision: "rev", root: folder },
      });
      const route = (decision: object | null, remove = false) =>
        host.shared.set(routeKey, {
          ...target,
          decision,
          remove,
          expires: Date.now() + 30000,
        });
      for (const action of [null, "discard", "rework"]) {
        tab.run.action = action;
        tab.run.questionRun = action ? null : "old";
        tab.reason.set_value("Keep this answer");
        for (const decision of [
          null,
          { runId: "other", version: 1, state: "inspection" },
        ]) {
          route(decision);
          assert.equal(tab.followSpace(cx), true);
          assert.equal(host.shared.get(routeKey), null);
          assert.equal(tab.state.selected, "old");
          assert.equal(tab.reason.value(), "Keep this answer");
          assert.equal(tab.run.action, action);
          assert.match(tab.state.notice, /Finish the current action/);
        }
      }
      assert.deepEqual(host.shared.get(visibleKey), {
        pane: "pane",
        projectId: folder,
      });
      let reviews = 0;
      tab.reviewRemoval = () => reviews++;
      route(null, true);
      tab.followSpace(cx);
      assert.equal(reviews, 0);
      tab.run.action = null;
      tab.reason.set_value("");
      route(null, true);
      tab.followSpace(cx);
      assert.equal(reviews, 1);
      assert.equal(tab.state.selected, "old");
      tab.state.data.projectId = "second";
      tab.followSpace(cx);
      assert.deepEqual(host.shared.get(visibleKey), {
        pane: "pane",
        projectId: "second",
      });
      route(null);
      tab.followSpace(cx);
      assert.equal(tab.state.page, "Work");
      await settle();
    },
  );
});

test("setup requires a destination and writes the editable starter only after confirmation", (t) => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "hf-setup-"))),
    cwd = process.cwd();
  const project = join(dir, "service with spaces"),
    home = join(dir, "data");
  seed(project);
  process.chdir(project);
  t.after(() => {
    process.chdir(cwd);
    rmSync(dir, { recursive: true, force: true });
  });
  const { core } = localCore();
  const snapshot = () => panelCommand(home, core, "improve").result;
  const first = snapshot();
  assert.equal(first.activeRevision, null);
  assert.equal(first.improve.examples.length, 2);
  const input = {
    command: "createFactory",
    requestId: "setup",
    destination: join(project, ".factory"),
    projectId: first.projectId,
    version: 1,
    name: "My project: tests",
    model: "gpt-5",
    maxAttempts: 4,
    shadowThreshold: 8.5,
  };
  const send = (data: object) => {
    const { token, path } = panelCommand(home, core, "prepare").result;
    writeFileSync(path, JSON.stringify(data));
    return panelCommand(home, core, "send", token);
  };
  const { destination, ...incomplete } = input;
  assert.equal(send(incomplete).ok, false);
  for (const changes of [
    { name: "  " },
    { model: "--help" },
    { reasoning: "unknown" },
    { maxAttempts: 0 },
    { shadowThreshold: 11 },
    { shadowThreshold: null },
    { projectId: "other" },
    { directory: project },
  ]) {
    assert.equal(send({ ...input, ...changes }).ok, false);
  }
  assert.equal(snapshot().revisions.length, 0);
  const created = send(input);
  assert.ok(created.ok, JSON.stringify(created));
  const { directory, revision } = created.result;
  assert.ok(directory.startsWith(home + "/"));
  const resolved = resolveFactory(directory);
  assert.equal(resolved.revision, revision);
  assert.equal(resolved.manifest.repository.name, "service with spaces");
  assert.equal(resolved.manifest.name, "My project: tests");
  assert.equal(
    resolved.manifest.workers.builder!.harness.reasoningLevel,
    "medium",
  );
  assert.equal(resolved.manifest.settings.shadowThreshold, 8.5);
  assert.equal(resolved.manifest.settings.maxAttempts, 4);
  assert.equal(resolved.manifest.scorer?.model, "herdr-checks-v1");
  assert.equal(JSON.stringify(resolved.manifest).includes("reminder"), false);
  assert.deepEqual(send(input), created);
  assert.equal(send({ ...input, name: "different" }).error?.code, "conflict");
  const preview = snapshot();
  assert.equal(preview.revisions.length, 1);
  assert.equal(preview.activeRevision, null);
  assert.equal(preview.graph.source, directory);
  assert.equal(preview.graph.ready, true);
  assert.equal(preview.graph.stages.length, 3);
  for (const reasoning of ["off", "high"]) {
    const reply = send({
      ...input,
      requestId: "setup-" + reasoning,
      reasoning,
    });
    assert.ok(reply.ok, JSON.stringify(reply.error));
    const createdFactory = resolveFactory(reply.result.directory);
    assert.equal(
      createdFactory.manifest.workers.builder!.harness.reasoningLevel,
      reasoning === "off" ? null : reasoning,
    );
  }
  assert.equal(preview.runs.length, 0);
  assert.equal(git(project, "status", "--porcelain"), "");
  const edit = {
    version: 1,
    projectId: first.projectId,
    source: revision,
    base: null,
    generation: 0,
    mode: "edit",
    edits: [],
    token: null,
    destination,
  };
  const { comparison, candidate } = send({
    ...edit,
    command: "reviewFactory",
    requestId: "review",
  }).result;
  const bound = send({
    ...edit,
    command: "activateFactory",
    requestId: "confirm",
    comparison,
    candidate,
  });
  assert.equal(bound.result.generation, 1);
  assert.equal(send({ ...input, requestId: "late" }).error?.code, "stale");
  assert.equal(snapshot().activeRevision, revision);
  assert.equal(resolveFactory(destination).revision, revision);
  assert.equal(git(project, "diff", "--cached", "--name-only"), "");
});

test("a review changed after an offline gap is reported even when it was first shown from cache", () => {
  const detail = (version: number) => ({
    runId: "fix",
    version,
    state: version === 1 ? "await_owner" : "discarded",
    gate: { gateId: "g" },
  });
  const state = model.initial();
  state.data = { detail: { ...detail(1), cached: true } };
  model.readFailed(state, "offline");
  assert.equal(state.online, false);
  model.applySnapshot(state, { detail: detail(2) });
  assert.match(state.notice, /review changed/);
  const fresh = model.initial();
  fresh.data = { detail: { ...detail(1), cached: true } };
  model.applySnapshot(fresh, { detail: detail(2) });
  assert.equal(fresh.notice, "", "A cache refresh alone stays quiet");
});

test("the empty panel explains a space on another computer", () => {
  assert.match(model.projectHint(true).join(" "), /on another computer/);
  assert.match(model.projectHint(false).join(" "), /at least one commit/);
});
