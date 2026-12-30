import { workspace } from "../support/checkout.ts";
import { localCore } from "../support/core.ts";
import { grant, remote, serve } from "../../src/machine/remote.ts";
import { deliveryCommand } from "../../src/delivery/cli.ts";
import { quality, qualityCommand } from "../../src/quality/report.ts";
import { append, completed, seal } from "../../src/quality/events.ts";
import { scoreTask } from "../../src/quality/task.ts";
import {
  scoredResults,
  stageResults,
  subject,
} from "../../src/quality/targets.ts";

import { requireCodex } from "../../src/delivery/codex.ts";
import { panelCommand } from "../../src/panel/bridge.ts";
import {
  backup,
  restore,
  cleanup,
  transaction,
} from "../../src/storage/database.ts";
import { envelope } from "../../src/commands.ts";
import { result } from "../../src/delivery/protocol.ts";
import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
  cpSync,
  existsSync,
  symlinkSync,
  mkdirSync,
  rmSync,
  writeFileSync,
  readFileSync,
} from "node:fs";
import { basename, join, dirname } from "node:path";
import { Store } from "../../src/storage/store.ts";
import type { Terminal } from "../../src/runtime/core.ts";
import { importFactory, showFactory } from "../../src/factory/revisions.ts";
import { resolveFactory } from "../../src/factory/resolve.ts";
import { demoTask, demoEdits, seed } from "../../src/delivery/demo.ts";
import { apply, git, readable } from "../../src/delivery/git.ts";
import {
  inventory,
  references,
  requestedPaths,
  validateReferences,
  validateScope,
} from "../../src/delivery/scope.ts";
import {
  create,
  drive,
  decide,
  cancel,
  clean,
  close,
} from "../../src/delivery/engine.ts";
import { prepare, consume } from "../../src/delivery/stages.ts";
import { finishAcceptance } from "../../src/delivery/decision.ts";
import { exclusive, register } from "../../src/delivery/coordinator.ts";
import { admit, queuePositions } from "../../src/delivery/queue.ts";
import { manage } from "../../src/projects/registry.ts";
import {
  load,
  history,
  retain,
  save,
  verifyEvidence,
  type Run,
} from "../../src/delivery/records.ts";

function setup(t: TestContext, env = process.env) {
  const { root: base, open } = workspace(t);
  const root = join(base, "project");
  seed(root, { factory: true });
  const input = resolveFactory(join(root, ".factory"));
  const store = open(root);
  importFactory(store, input, true);
  return { root, store, ...localCore(env) };
}

test("deliver one retry fix, rework offline case and accept only the frozen second patch", (t) => {
  const { root, store, core } = setup(t);
  const head = git(root, "rev-parse", "HEAD");
  writeFileSync(join(root, "owner.txt"), "staged");
  git(root, "add", "owner.txt");
  writeFileSync(join(root, "owner.txt"), "unstaged");
  const index = git(root, "write-tree");
  create(store, "fix");
  const first = drive(store, core, "fix");
  assert.equal(first.state, "await_owner", JSON.stringify(first));
  assert.equal(first.regression?.exit, 1);
  assert.equal(first.check?.exit, 0);
  const gate = first.gate!;
  assert.throws(
    () => decide(store, "fix", { ...gate, gateId: "forged" }, "accept", ""),
    /current gate/,
  );
  assert.throws(
    () =>
      decide(store, "fix", { ...gate, evidenceDigest: "forged" }, "accept", ""),
    /current gate/,
  );
  decide(
    store,
    "fix",
    gate,
    "rework",
    "Test an offline replay",
    first.version,
    undefined,
    "defect",
  );
  const second = drive(store, core, "fix");
  assert.equal(second.state, "await_owner", second.reason);
  assert.match(second.candidate!.diff, /offline replay/);
  assert.throws(() => decide(store, "fix", gate, "accept", ""), /current gate/);
  const done = decide(store, "fix", second.gate!, "accept", "");
  assert.equal(done.state, "accepted");
  assert.equal(done.branch, "herdr/" + basename(second.work));
  const qualityView = quality(store, { cohort: "demo" });
  assert.equal(qualityView.metrics.firstPass.value, 0);
  assert.equal(qualityView.metrics.falsePositives.value, 1);
  assert.equal(qualityView.cases[0]?.gates.length, 2);
  assert.equal(qualityView.cases[0]?.taskScore?.label, "needs-work");
  assert.deepEqual(qualityView.metrics.coverage.denominator, ["fix"]);
  assert.equal(
    git(root, "rev-parse", done.branch + "^{tree}"),
    second.candidate!.tree,
  );
  assert.equal(git(root, "rev-parse", "HEAD"), head);
  assert.equal(git(root, "write-tree"), index);
  assert.equal(readFileSync(join(root, "owner.txt"), "utf8"), "unstaged");
  assert.deepEqual(
    history(store, "fix")
      .filter((row) => row.decision)
      .map((row) => row.decision),
    ["rework", "accept"],
  );
  assert.equal(load(store, "fix").cleaned, true);
  assert.ok(!existsSync(done.work));
  assert.equal(clean(store, "fix").cleaned, true);
});

test("same-title acceptances reserve worktree names and skip occupied branches", (t) => {
  const { store, core, root } = setup(t);
  const review = (id: string) => {
    create(store, id, { ...demoTask, task: "Fix café retries!" });
    return drive(store, core, id);
  };
  const first = review("one");
  const second = review("two");
  const name = "herdr/fix-cafe-retries";
  assert.equal(basename(first.work), "fix-cafe-retries");
  const pending = transaction(store.db, () =>
    decide(store, first.runId, first.gate!, "accept", ""),
  );
  assert.equal(pending.branch, name);
  git(root, "branch", name + "-2");
  git(root, "branch", name + "-3/topic");
  const accepted = decide(store, second.runId, second.gate!, "accept", "");
  assert.equal(accepted.branch, name + "-4");
  assert.equal(
    git(root, "rev-parse", accepted.branch!),
    second.candidate!.commit,
  );
  assert.equal(git(root, "rev-parse", name + "-2"), second.base);
  assert.equal(drive(store, core, first.runId).branch, name);
  assert.equal(git(root, "rev-parse", name), first.candidate!.commit);
});

test("worktree edits and missing evidence block acceptance", (t) => {
  const { store, core, root } = setup(t);
  create(store, "risk");
  const run = drive(store, core, "risk");
  const gate = run.gate!;
  const accept = () => decide(store, "risk", gate, "accept", "");
  const file = join(run.work, "reminders.mjs");
  const bytes = readFileSync(file);
  writeFileSync(file, "unexpected edits");
  assert.throws(accept, /worktree changed/);
  writeFileSync(file, bytes);
  rmSync(join(store.root, "objects", run.evidence.check!));
  assert.throws(accept, /Missing or changed/);
  writeFileSync(file, "user edits");
  assert.equal(
    decide(store, "risk", gate, "discard", "Lost evidence").state,
    "discarded",
  );
  assert.equal(readFileSync(file, "utf8"), "user edits");
  assert.equal(load(store, "risk").cleaned, undefined);
  assert.throws(() => clean(store, "risk"), /unexpected/);
});

test("the third rework exhausts the budget and only a fresh discard closes the gate", (t) => {
  const { store, core, terminals } = setup(t);
  create(store, "limit");
  for (let attempt = 1; attempt <= 3; attempt++) {
    const run = drive(store, core, "limit");
    assert.equal(run.attempt, attempt);
    const result = decide(
      store,
      "limit",
      run.gate!,
      "rework",
      "Check offline retries",
    );
    assert.equal(result.state, attempt === 3 ? "exhausted" : "running");
  }
  const run = load(store, "limit");
  assert.throws(
    () => decide(store, "limit", run.gate!, "accept", ""),
    /closed/,
  );
  assert.equal(terminals.size, 13);
  assert.equal(
    decide(store, "limit", run.gate!, "discard", "Reached cap").state,
    "discarded",
  );
  const replacement = create(store, "replacement", demoTask, undefined, {
    base: run.base,
    revision: run.revision,
    taskType: "Bug fix",
    replaces: "limit",
  });
  assert.equal(replacement.replaces, "limit");
  assert.equal(replacement.attempt, 1);
  assert.deepEqual(replacement.evidence, {});
  cancel(store, core, "replacement");
});

test("runs beyond the parallel limits queue, start in order and cancel before they start", (t) => {
  const { store, core } = setup(t);
  assert.equal(create(store, "first").state, "running");
  assert.equal(create(store, "second").state, "running");
  const third = create(store, "third");
  const fourth = create(store, "fourth");
  assert.equal(third.state, "queued");
  assert.equal(fourth.state, "queued");
  assert.ok(!existsSync(third.work));
  assert.deepEqual(
    [...queuePositions(store)],
    [
      ["third", 1],
      ["fourth", 2],
    ],
  );
  assert.deepEqual(admit(store), []);
  assert.equal(cancel(store, core, "fourth").state, "canceled");
  assert.ok(!existsSync(dirname(fourth.work)));
  assert.equal(drive(store, core, "first").state, "await_owner");
  assert.deepEqual(admit(store), ["third"]);
  assert.equal(load(store, "third").state, "running");
  assert.ok(existsSync(third.work));
  assert.equal(git(third.work, "rev-parse", "HEAD"), third.base);
  manage(store, "parallel", "1");
  assert.equal(create(store, "fifth").state, "queued");
  manage(store, "parallel", "unlimited");
  assert.deepEqual(admit(store), ["fifth"]);
  manage(store, "limit", "2");
  assert.equal(create(store, "sixth").state, "queued");
  assert.throws(() => manage(store, "parallel", "33"), /Use projects/);
});

test("cancellation during a check waits for confirmed exit and never launches review", (t) => {
  const { store, core, root, terminals } = setup(t);
  const launch = core.launch;
  let pending: Terminal | undefined;
  core.launch = (job) => {
    const address = launch(job);
    if (job.stage === "check") {
      pending = terminals.get(job.executionId)!;
      pending.state = "live";
    }
    return address;
  };
  let signals = 0;
  core.wait = () => {
    throw Error("Core unavailable");
  };
  core.cancel = (address) => {
    assert.equal(address, pending!.address);
    signals++;
  };
  const run = create(store, "stop");
  assert.equal(drive(store, core, "stop").state, "inspection");
  assert.equal(cancel(store, core, "stop").state, "canceling");
  assert.throws(() => clean(store, "stop"), /active/);
  assert.equal(create(store, "next").state, "running");
  assert.equal(cancel(store, core, "next").state, "canceled");
  pending!.state = "finished";
  assert.equal(drive(store, core, "stop").state, "canceled");
  assert.equal(signals, 1);
  assert.equal(terminals.size, 4);
  assert.equal(git(root, "rev-parse", "HEAD"), run.base);
  assert.equal(git(root, "status", "--porcelain"), "");
  assert.equal(clean(store, "stop").cleaned, true);
});

test("JSON decision receipts replay before version checks and reject forged privileges", (t) => {
  const { store, core } = setup(t);
  create(store, "json");
  const r = drive(store, core, "json");
  const sealed = store.db
    .prepare("SELECT payload FROM quality_events WHERE kind='shadow'")
    .get();
  assert.equal(JSON.parse(String(sealed?.payload)).recommend, true);
  const panel = panelCommand(store.root, core, "snapshot", "json");
  const before = panelCommand(
    store.root,
    core,
    "quality",
    JSON.stringify({ cohort: "demo" }),
  );
  assert.ok(panel.ok && before.ok);
  assert.equal(before.result.quality.metrics.agreement.value, null);
  for (const out of [
    panel,
    before,
    qualityCommand(store, ["show", "json"]),
    load(store, "json"),
    history(store, "json"),
  ])
    assert.doesNotMatch(
      JSON.stringify(out),
      /Points earned|"recommend"|"shadow":/,
    );
  const request = {
    version: 1,
    command: "decide",
    requestId: "owner",
    projectId: r.projectId,
    runId: r.runId,
    expectedVersion: r.version,
    disposition: "accept",
    ...r.gate,
  };
  assert.equal(envelope(store, core, { ...request, actor: "owner" }).ok, false);
  assert.equal(
    envelope(store, core, { ...request, expectedVersion: r.version - 1 }).ok,
    false,
  );
  const first = envelope(store, core, request);
  assert.equal(first.ok, true);
  assert.deepEqual(envelope(store, core, request), first);
  assert.equal(
    envelope(store, core, { ...request, disposition: "discard" }).ok,
    false,
  );
  assert.equal(load(store, "json").state, "accepted");
  assert.equal(quality(store).cases.length, 0);
  assert.equal(
    quality(store, { cohort: "demo", taskType: "nonmatching" }).cases.length,
    0,
  );
  assert.equal(
    quality(store, { cohort: "demo", to: "2000-01-01" }).cases.length,
    0,
  );
  const after = quality(store, {
    cohort: "demo",
    revision: r.revision,
    evaluator: "checks-v1",
  });
  assert.equal(after.metrics.agreement.value, 1);
  assert.equal(after.cases[0]?.taskScore?.label, "clean");
  assert.equal(after.cases[0]?.gates[0]?.shadow?.recommend, true);
  assert.equal(after.cases[0]?.gates.length, 1);
  assert.equal(after.cases.length, 1);
  for (let i = 0; i < 2; i++)
    qualityCommand(store, ["correct", "json", "Reverted after release"]);
  const corrected = quality(store, { cohort: "demo" });
  assert.equal(corrected.cases[0]!.corrections.length, 1);
  assert.deepEqual(corrected.metrics, after.metrics);
  assert.throws(() => store.db.exec("DELETE FROM quality_events"), /immutable/);
  assert.equal(history(store, "json").filter((row) => row.decision).length, 1);
});

test("a worker result cannot approve, change identity or escape the approved paths", (t) => {
  const { store, core } = setup(t);
  const output = {
    stage: "review",
    executionId: "task",
    inputDigest: "digest",
    payload: { summary: "ok", findings: [] },
  };
  assert.throws(() =>
    result("review", "task", "digest", { ...output, approval: true }),
  );
  assert.throws(() => result("review", "other", "digest", output));
  assert.throws(() => result("review", "task", "old", output));
  const launch = core.launch;
  core.launch = (job) => {
    const address = launch(job);
    if (job.stage === "build") {
      const path = join(job.directory, "result.json");
      const data = JSON.parse(readFileSync(path, "utf8"));
      data.payload.edits[0].path = "../owner";
      writeFileSync(path, JSON.stringify(data));
    }
    return address;
  };
  create(store, "bad");
  assert.equal(drive(store, core, "bad").state, "failed");
});

test("a worker cannot select hidden, linked, untracked, ambiguous or excluded content", (t) => {
  const { root, store } = setup(t);
  const base = git(root, "rev-parse", "HEAD");
  const run = { work: root, base, task: demoTask };
  mkdirSync(join(root, "lib"));
  symlinkSync(dirname(root), join(root, "linked"));
  writeFileSync(join(root, "untracked.js"), "untracked");
  const credential = "credentials.json";
  writeFileSync(join(root, credential), "private");
  git(root, "add", credential);
  git(root, "commit", "-qm", "fixture");
  run.base = git(root, "rev-parse", "HEAD");
  assert.deepEqual(inventory(run), ["reminders.mjs"]);
  validateScope(run, ["reminders.mjs", "lib/new.mjs"]);
  for (const file of [
    "../outside",
    "*.js",
    ".git/config",
    "./reminders.mjs",
    join(root, "reminders.mjs"),
    "linked/file",
    "lib",
    "reminders.mjs/sub",
    "untracked.js",
    "REMINDERS.MJS",
    credential,
    "secret.key",
    "auth.json",
    "node_modules/something.js",
  ]) {
    assert.throws(() => validateScope(run, [file]), file);
  }
  assert.throws(() => validateScope(run, ["new", "NEW"]));
  assert.throws(() => validateScope(run, []));
  assert.throws(() =>
    validateScope(
      run,
      Array.from({ length: 25 }, (_, i) => String(i)),
    ),
  );
  const obsolete = { ...demoTask, files: ["reminders.mjs"] };
  assert.throws(() => create(store, "invalid", obsolete), /Use task/);
  assert.equal(store.db.prepare("SELECT 1 FROM deliveries").get(), undefined);
});

test("scope lists files the instructions name first and accepts committed files beyond the list", (t) => {
  const { root } = setup(t);
  mkdirSync(join(root, "guides/templates"), { recursive: true });
  mkdirSync(join(root, "src"));
  for (let i = 0; i < 1020; i++)
    writeFileSync(join(root, "src/reminder-" + i + ".js"), "");
  for (const file of ["guides/style.md", "guides/templates/culture.md"])
    writeFileSync(join(root, file), "Guide");
  writeFileSync(join(root, "guides/large.md"), "x".repeat(65536));
  git(root, "add", ".");
  git(root, "commit", "-qm", "guides");
  const run = {
    work: root,
    base: git(root, "rev-parse", "HEAD"),
    task: { ...demoTask, task: "Change a reminder." },
  };
  const hidden = inventory(run);
  assert.equal(hidden.length, 1000);
  assert.ok(!hidden.includes("guides/style.md"));
  validateScope(run, ["guides/style.md", "guides/templates/culture.md"]);

  const listed = inventory(
    run,
    "Read `guides/style.md`. Pick one template in `guides/templates/`.",
  );
  assert.equal(listed.length, 1000);
  assert.deepEqual(listed.slice(0, 2), [
    "guides/style.md",
    "guides/templates/culture.md",
  ]);
  validateScope(run, ["guides/large.md"]);
  assert.throws(
    () => validateScope(run, ["guides/Style.md"]),
    /guides\/Style\.md.*exact name/,
  );
});

test("a factory without automated checks goes from build straight to review", (t) => {
  const { root: base, open } = workspace(t);
  const root = join(base, "project");
  seed(root, { factory: true });
  const yaml = join(root, ".factory/factory.yaml");
  writeFileSync(
    yaml,
    readFileSync(yaml, "utf8").replace("checks: [node-test]", "checks: []"),
  );
  git(root, "commit", "-qam", "No checks");
  const input = resolveFactory(join(root, ".factory"));
  assert.deepEqual(input.manifest.settings.checks, []);
  const store = open(root);
  importFactory(store, input, true);
  const { core } = localCore(process.env);
  create(store, "unchecked", {
    ...demoTask,
    task: "Make saves idempotent without the regression test.",
  });
  const r = drive(store, core, "unchecked");
  assert.equal(r.check?.skipped, true, JSON.stringify(r));
  assert.equal(r.check?.exit, 0);
  assert.ok(r.review);
});

test("content repositories can scope images, unicode names and read guides without editing them", (t) => {
  const { root } = setup(t);
  mkdirSync(join(root, "posts"), { recursive: true });
  mkdirSync(join(root, ".claude/skills"), { recursive: true });
  mkdirSync(join(root, "auth"), { recursive: true });
  writeFileSync(join(root, "AGENTS.md"), "Write plainly.");
  writeFileSync(join(root, "posts/AGENTS.md"), "Posts use the template.");
  writeFileSync(join(root, ".claude/skills/post.md"), "Post skill.");
  writeFileSync(join(root, "posts/Q&A über.md"), "Draft");
  writeFileSync(join(root, "posts/card.png"), Buffer.from([137, 80, 0, 1]));
  writeFileSync(join(root, "auth/login.md"), "Login copy");
  writeFileSync(join(root, "secrets.json"), "{}");
  git(root, "add", "-f", ".");
  git(root, "commit", "-qm", "content");
  const run = {
    work: root,
    base: git(root, "rev-parse", "HEAD"),
    task: { ...demoTask, task: "Write a post." },
  };
  validateScope(run, ["posts/Q&A über.md", "posts/card.png", "auth/login.md"]);
  assert.throws(() => validateScope(run, ["secrets.json"]), /excluded/);
  assert.throws(() => validateScope(run, [".claude/skills/post.md"]));
  assert.ok(inventory(run).includes(".claude/skills/post.md"));
  validateReferences(run, [".claude/skills/post.md"]);
  assert.throws(() => validateReferences(run, ["secrets.json"]));
  assert.throws(() => validateReferences(run, ["missing.md"]));
  const scoped = {
    ...run,
    scope: {
      files: ["posts/Q&A über.md", "posts/card.png"],
      references: [".claude/skills/post.md"],
    },
  };
  assert.deepEqual(references(scoped).references, {
    ".claude/skills/post.md": "Post skill.",
    "AGENTS.md": "Write plainly.",
    "posts/AGENTS.md": "Posts use the template.",
  });
  assert.throws(
    () =>
      apply(
        root,
        [{ path: "posts/card.png", content: "text", executable: false }],
        ["posts/card.png"],
      ),
    /through its MCP server/,
  );
  const diff =
    "diff --git a/a.md b/a.md\n+text\ndiff --git a/c.pen b/c.pen\nindex 1..2\nGIT binary patch\nliteral 9\nzcmV\n";
  assert.equal(
    readable(
      diff.replace(
        "GIT binary patch\nliteral 9\nzcmV",
        "--- a/c.pen\n+++ b/c.pen\n@@ -1 +1 @@\n-old\n+new",
      ),
    ),
    readable(diff),
  );
  assert.equal(
    readable(diff),
    "diff --git a/a.md b/a.md\n+text\ndiff --git a/c.pen b/c.pen\nindex 1..2\nBinary file changed. Content not shown.\n",
  );
});

for (const auth of ["api-key", "subscription"] as const)
  test(`Offline Codex ${auth} handles scoped edits and independent blocking review`, (t) => {
    const { store, root, core } = setup(t, {
      ...process.env,
      CODEX_API_KEY: "fixture-key",
    });
    const binary = join(dirname(root), "fixture-codex");
    const answer = (value: unknown) => JSON.stringify(JSON.stringify(value));
    const end = { to: "end", reason: "Close the gate" };
    const scope = {
      behavior: demoTask.acceptance,
      reproduction: demoTask.task,
      files: demoEdits(1).map((edit) => edit.path),
      routes: {
        accept: end,
        discard: end,
        rework: { to: "implement", reason: "Apply feedback" },
      },
    };
    const build = { summary: "Fix retries", edits: demoEdits(1) };
    const review = {
      summary: "Review complete",
      findings: [{ severity: "blocking", evidence: "Missing offline case" }],
    };
    // A standalone executable exercises the same sandbox as the installed CLI.
    execFileSync("/usr/bin/cc", ["-x", "c", "-", "-o", binary], {
      input: `
    #include <stdio.h>
    #include <stdlib.h>
    #include <string.h>
    int main(int argc,char **argv){
      if(argc==2 && !strcmp(argv[1],"--version")){puts("codex-cli fixture");return 0;}
      const char *key=getenv("CODEX_API_KEY"), *home=getenv("CODEX_HOME");
      if(!home)return 7;
      char marker[4096];
      snprintf(marker,sizeof(marker),"%s/auth.json",home);
      if(argc>1 && !strcmp(argv[1],"login")){
        if(key)return 8;
        if(strcmp(argv[argc-1],"status"))return 9;
        if(!fopen(marker,"r")){fputs("Not logged in",stderr);return 1;}
        fputs("Logged in using ChatGPT",stderr);return 0;
      }
      if(argc<10 || strcmp(argv[1],"exec") || strcmp(argv[argc-1],"-"))return 1;
      if(${auth === "subscription" ? 1 : 0}){
        if(key || !fopen(marker,"r"))return 10;
      }else if(!key || strcmp(key,"fixture-key") || fopen(marker,"r"))return 11;
      char prompt[65536]={0},schema[8192]={0};
      fread(prompt,1,sizeof(prompt)-1,stdin);
      FILE *in=fopen("schema.json","r");
      fread(schema,1,sizeof(schema)-1,in);
      FILE *out=fopen("answer.json","w");
      if(strstr(prompt,"Clear README")){
        if(!strstr(prompt,"README.md"))return 13;
        if(strstr(schema,"routes") && strstr(prompt,"sample content"))return 14;
        if(strstr(schema,"edits") && (!strstr(prompt,"sample content") || strstr(prompt,"rows.push")))return 15;
        fputs(strstr(schema,"routes")?${answer({ ...scope, files: ["README.md"] })}:strstr(schema,"edits")?${answer({ summary: "Clear README", edits: [{ path: "README.md", content: "", executable: false }] })}:${answer({ summary: "Document empty", findings: [] })},out);
        return fclose(out);
      }
      if(!strstr(prompt,"reminders.mjs"))return 2;
      fputs(strstr(schema,"routes")?${answer(scope)}:strstr(schema,"edits")?${answer(build)}:${answer(review)},out);
      return fclose(out);
    }
  `,
    });
    const override = process.env.SHEEP_FACTORY_CODEX;
    t.after(() => {
      if (override === undefined) delete process.env.SHEEP_FACTORY_CODEX;
      else process.env.SHEEP_FACTORY_CODEX = override;
    });
    process.env.SHEEP_FACTORY_CODEX = binary;
    core.codexCredential = () =>
      auth === "subscription" ? "missing" : "configured";
    if (auth === "subscription") {
      const { base, activeRevision } = panelCommand(
        store.root,
        core,
        "snapshot",
      ).result;
      const { token, path } = panelCommand(store.root, core, "prepare").result;
      writeFileSync(
        path,
        JSON.stringify({
          version: 1,
          requestId: "start",
          projectId: store.projectId,
          command: "start",
          expectedVersion: 0,
          runId: "mock",
          adapter: "codex",
          task: demoTask,
          taskType: "Bug fix",
          base,
          revision: activeRevision,
        }),
      );
      const blocked = panelCommand(store.root, core, "send", token);
      assert.match(blocked.error!.message, /codex login/);
      assert.equal(
        store.db.prepare("SELECT count(*) AS n FROM deliveries").get()?.n,
        0,
      );
      mkdirSync(process.env.CODEX_HOME!, { mode: 0o700 });
      writeFileSync(
        join(process.env.CODEX_HOME!, "auth.json"),
        "offline-login-marker",
      );
    }
    const adapter = requireCodex(store, core);
    assert.equal(adapter.auth, auth);
    create(store, "mock", demoTask, adapter);
    const r = drive(store, core, "mock");
    assert.equal(r.state, "await_owner", r.reason);
    assert.equal(r.check?.exit, 0);
    assert.throws(
      () => decide(store, "mock", r.gate!, "accept", ""),
      /blocking finding/,
    );
    assert.equal(r.auth, auth);
    decide(
      store,
      r.runId,
      r.gate!,
      "discard",
      "Confirmed defect",
      r.version,
      undefined,
      "defect",
    );
    assert.equal(quality(store).cost.complete, false);
    qualityCommand(store, ["cost", "mock", "1", "0.25"]);
    assert.equal(quality(store).cost.knownUsd, 0.25);
    assert.throws(
      () => qualityCommand(store, ["cost", "mock", "1", "0.50"]),
      /already/,
    );
    assert.doesNotMatch(JSON.stringify(r), /fixture-key|offline-login-marker/);

    writeFileSync(join(root, "README.md"), "sample content");
    git(root, "add", "README.md");
    if (auth === "subscription") {
      writeFileSync(
        join(root, "existing.test.mjs"),
        'import test from "node:test";test("existing",()=>{});',
      );
      git(root, "add", "existing.test.mjs");
    }
    git(root, "commit", "-qm", "Example document");
    create(
      store,
      "document",
      { task: "Clear README", acceptance: "README is empty", seconds: 30 },
      adapter,
    );
    const doc = drive(store, core, "document");
    assert.equal(doc.state, "await_owner", doc.reason);
    assert.equal(doc.check?.exit, 0);
    assert.equal(!!doc.check?.empty, auth === "api-key");
    assert.deepEqual(doc.candidate?.tests, []);
    assert.equal(doc.regression, undefined);
    assert.equal(doc.evidence.regression, undefined);
    assert.equal(
      panelCommand(store.root, core, "snapshot", "document").result.detail
        .canAccept,
      true,
    );
    const accepted = decide(store, "document", doc.gate!, "accept", "");
    assert.equal(accepted.state, "accepted");
    assert.equal(git(root, "show", accepted.branch + ":README.md"), "");
    assert.equal(
      readFileSync(join(root, "README.md"), "utf8"),
      "sample content",
    );
  });

test("recovery binds a lost launch once and backup preserves decision evidence", (t) => {
  const { store, core, terminals, root } = setup(t);
  const launch = core.launch;
  core.launch = (job) => {
    launch(job);
    throw Error("lost launch response");
  };
  const find = core.find;
  core.find = () => [];
  create(store, "lost");
  assert.equal(drive(store, core, "lost").state, "inspection");
  core.find = find;
  const r = drive(store, core, "lost");
  assert.equal(r.state, "await_owner");
  assert.equal(terminals.size, 5);
  store.db.exec("DELETE FROM delivery_evidence");
  cleanup(store.db, store.root, true);
  store.rebuild();
  assert.equal(
    store.db.prepare("SELECT count(*) n FROM delivery_evidence").get()?.n,
    6,
  );
  const copy = join(dirname(root), "backup"),
    dest = join(dirname(root), "restore");
  backup(store.db, store.root, copy);
  restore(copy, dest);
  const restored = new Store(dest);
  t.after(() => restored.close());
  assert.deepEqual(load(restored, "lost"), r);
  assert.throws(
    () => decide(restored, "lost", r.gate!, "accept", ""),
    /original delivery store/,
  );
  assert.equal(decide(store, "lost", r.gate!, "accept", "").state, "accepted");
});

test("a failing candidate is reviewed but cannot be accepted", (t) => {
  const { store, root, core } = setup(t);
  writeFileSync(
    join(root, "existing.test.mjs"),
    'import test from "node:test";test("other requirement",()=>{throw Error("failed")})',
  );
  git(root, "add", "existing.test.mjs");
  git(root, "commit", "-qm", "Existing independent failure");
  create(store, "red");
  const run = drive(store, core, "red");
  assert.equal(run.state, "await_owner");
  assert.equal(run.check?.exit, 1);
  assert.doesNotMatch(run.regression!.log, /other requirement/);
  assert.match(run.check!.log, /other requirement/);
  assert.throws(
    () => decide(store, "red", run.gate!, "accept", ""),
    /passing checks/,
  );
});

test("cancel between rework and the next build retains the last known worktree identity", (t) => {
  const { store, core } = setup(t);
  create(store, "pause");
  const run = drive(store, core, "pause");
  decide(store, "pause", run.gate!, "rework", "Add offline case");
  assert.equal(cancel(store, core, "pause").state, "canceled");
  assert.equal(clean(store, "pause").cleaned, true);
});

test("a late shadow score cannot count or block a discard, even with a replayed receipt", (t) => {
  const { store, core } = setup(t);
  create(store, "late");

  store.db.exec(
    "CREATE TRIGGER fail_score BEFORE INSERT ON quality_events WHEN NEW.kind='shadow' BEGIN SELECT RAISE(ABORT,'offline'); END;",
  );
  const gate = drive(store, core, "late");
  assert.equal(gate.state, "await_owner");
  store.db.exec("DROP TRIGGER fail_score");
  const decideOnce = () =>
    decide(
      store,
      "late",
      gate.gate!,
      "discard",
      "Change of scope",
      gate.version,
      "req",
      "scope",
    );
  const done = decideOnce();
  assert.deepEqual(decideOnce(), done);
  seal(store, gate, { status: "scored", recommend: true });
  const q = quality(store, { cohort: "demo" });
  assert.deepEqual(q.gaps.late, ["late"]);
  assert.deepEqual(q.gaps.unknown, ["late"]);
  assert.equal(q.metrics.coverage.value, 0);
  assert.equal(q.metrics.firstPass.value, null);
});

test("linked replacement after a failed builder preserves one logical task and all its costs", (t) => {
  const { store, core } = setup(t);
  const launch = core.launch;
  core.launch = (job) => {
    const address = launch(job);
    if (job.stage === "build") rmSync(join(job.directory, "result.json"));
    return address;
  };
  create(store, "broken");
  assert.equal(drive(store, core, "broken").state, "failed");
  core.launch = launch;
  deliveryCommand(store.root, core, ["retry", "broken", "replacement"]);
  const second = load(store, "replacement");
  assert.equal(second.priorBuilds, 1);
  decide(store, second.runId, second.gate!, "accept", "");
  assert.throws(
    () => deliveryCommand(store.root, core, ["retry", "broken", "duplicate"]),
    /last failed/,
  );
  const q = quality(store, { cohort: "demo" });
  assert.equal(q.taskCount, 1);
  assert.equal(q.metrics.firstPass.value, 0);
  assert.equal(q.metrics.coverage.value, 1);
  assert.deepEqual(q.gaps.failed, ["broken"]);
  assert.equal(q.cost.attempts, 2);
});

test("scoring can be disabled independently of delivery and the owner label", (t) => {
  const { store, core } = setup(t);
  const flag = process.env.SHEEP_FACTORY_SCORING;
  try {
    process.env.SHEEP_FACTORY_SCORING = "off";
    create(store, "unscored");
    const r = drive(store, core, "unscored");
    assert.ok(r.gate, [r.stage, r.state, r.reason].join(" "));
    decide(store, r.runId, r.gate, "accept", "");
    const report = quality(store, { cohort: "demo" });
    assert.equal(report.metrics.firstPass.value, 1);
    assert.equal(report.metrics.agreement.value, null);
    assert.deepEqual(report.gaps.disabled, ["unscored"]);
    assert.equal(report.cases[0]?.gates[0]?.outcome, "good");
    assert.equal(report.cases[0]?.taskScore?.status, "disabled");
  } finally {
    if (flag === undefined) delete process.env.SHEEP_FACTORY_SCORING;
    else process.env.SHEEP_FACTORY_SCORING = flag;
  }
});

test("two projects can review the same run ID without sharing owner authority", (t) => {
  const { store, core, root } = setup(t);
  create(store, "overlap");
  const first = drive(store, core, "overlap");
  assert.ok(first.gate);
  const secondRoot = join(dirname(root), "other");
  seed(secondRoot);
  process.chdir(secondRoot);
  const other = new Store(store.root);
  t.after(() => other.close());

  const alternate = join(secondRoot, ".factory");
  cpSync(new URL("../../examples/reminders", import.meta.url), alternate, {
    recursive: true,
  });
  writeFileSync(
    join(alternate, "stages/implement.md"),
    "Implement the change for the other project.\n",
  );
  importFactory(other, resolveFactory(alternate), true);
  create(other, "overlap", { ...demoTask, seconds: 21 });
  const second = drive(other, core, "overlap");
  assert.ok(second.gate);
  assert.notEqual(first.revision, second.revision);
  assert.notEqual(first.task.seconds, second.task.seconds);
  assert.notEqual(first.gate.evidenceDigest, second.gate.evidenceDigest);
  const request = {
    version: 1,
    projectId: store.projectId,
    requestId: "wrong-gate",
    command: "decide",
    runId: "overlap",
    expectedVersion: first.version,
    disposition: "discard",
    reason: "wrong project",
    ...first.gate,
  };
  assert.equal(envelope(other, core, request).ok, false);
  assert.equal(
    envelope(other, core, { ...request, projectId: other.projectId }).ok,
    false,
  );
  assert.equal(load(other, "overlap").state, "await_owner");
  assert.equal(load(store, "overlap").state, "await_owner");
  const client = new Store(join(dirname(root), "client"));
  t.after(() => client.close());
  const access = grant(other, "read");
  const connected = remote(
    client,
    core,
    ["enroll", "review", "fixture", access.projectId, access.identity!],
    (_, message) => serve(other, core, message),
  );
  assert.equal(connected.runs[0].state, "await_owner");
  const disconnected = remote(client, core, ["status", "review"], () => null);
  assert.equal(disconnected.stale, true);
  assert.deepEqual(disconnected.capabilities, []);
  assert.equal(
    JSON.stringify(disconnected).includes(second.candidate!.diff),
    false,
  );
  for (const table of [
    "deliveries",
    "delivery_evidence",
    "receipts",
    "factory_files",
  ]) {
    assert.equal(
      client.db.prepare("SELECT count(*) n FROM " + table).get()?.n,
      0,
    );
  }
  assert.deepEqual(load(other, "overlap").gate, second.gate);
});

test("read-only stages pass evidence to Build and Review and rework repeats only post-build reports", (t) => {
  const { root: dir, open } = workspace(t);
  const root = join(dir, "project"),
    { base } = seed(root);
  const store = open(root);
  const factory = join(root, ".factory");
  cpSync(new URL("../../examples/reminders", import.meta.url), factory, {
    recursive: true,
  });
  const config = join(factory, "factory.yaml");
  writeFileSync(
    config,
    readFileSync(config, "utf8")
      .replace(
        "to: implement",
        "to: plan\n    plan:\n      worker: foreman\n      prompt: Outline the approach.\n      to: implement",
      )
      .replace(
        "to: review",
        "to: verify\n    verify:\n      worker: foreman\n      prompt: Compare checks.\n      to: review",
      ),
  );
  const { revision } = importFactory(store, resolveFactory(factory), true);
  const work = join(store.root, "delivery-fixture", "work");
  git(root, "worktree", "add", "--detach", work, base);
  const run: Run = {
    projectId: store.projectId,
    runId: "staged",
    version: 0,
    revision,
    attempt: 1,
    limit: 3,
    root,
    work,
    workHead: base,
    base,
    adapter: "demo",
    task: demoTask,
    stage: "scope",
    state: "running",
    evidence: {},
  };
  save(store, run, "queued");
  const { core } = localCore();
  const step = (stage: Run["stage"]) => {
    const r = load(store, run.runId);
    assert.equal(r.stage, stage);
    const job = prepare(store, r);
    const input = JSON.parse(
      readFileSync(join(job.directory, "input.json"), "utf8"),
    );
    if (stage === "regression" || stage === "check") {
      // Fixed TAP evidence keeps this state-machine test independent of the OS sandbox.
      writeFileSync(
        join(job.directory, "result.json"),
        JSON.stringify({
          stage,
          executionId: job.executionId,
          inputDigest: job.inputDigest,
          payload: {
            exit: stage === "check" ? 0 : 1,
            argv: ["--test"],
            nodeVersion: process.version,
            log: "fixture",
            durationMs: 1,
          },
        }),
      );
    } else core.launch(job);
    consume(store, r, job);
    return input;
  };
  step("scope");
  const plan = step("analysis");
  assert.match(plan.instructions, /Outline the approach/);
  assert.ok(plan.context.files["reminders.mjs"]);
  for (let attempt = 1; attempt <= 2; attempt++) {
    const build = step("build");
    assert.deepEqual(
      build.context.stageReports.map((r: { name: string }) => r.name),
      ["plan"],
    );
    step("regression");
    step("check");
    const verify = step("analysis");
    assert.equal(verify.context.check.exit, 0);
    assert.ok(verify.context.diff);
    assert.equal(verify.context.files, undefined);
    const review = step("review");
    assert.equal(review.context.stageReports[1].name, "verify");
    const gated = load(store, run.runId);
    assert.equal(gated.state, "await_owner");
    assert.ok(gated.evidence["analysis-1"] && gated.evidence["analysis-3"]);
    verifyEvidence(store, gated);
    if (attempt === 1)
      decide(
        store,
        run.runId,
        gated.gate!,
        "rework",
        "Test offline retries",
        gated.version,
        undefined,
        "defect",
      );
  }
});

test("resume after a foreman route conflict reruns scope instead of failing on retained evidence", (t) => {
  const { store, core } = setup(t);
  const launch = core.launch;
  let conflict = true;
  core.launch = (job) => {
    const address = launch(job);
    if (job.stage === "scope" && conflict) {
      conflict = false;
      const path = join(job.directory, "result.json");
      const value = JSON.parse(readFileSync(path, "utf8"));
      const routes = (value.payload ?? value.result ?? value).routes;
      routes.rework.to = "bogus";
      writeFileSync(path, JSON.stringify(value));
    }
    return address;
  };
  create(store, "routes");
  const paused = drive(store, core, "routes");
  assert.equal(paused.state, "inspection");
  assert.match(paused.reason!, /routes conflict/);
  const resumed = drive(store, core, "routes");
  assert.equal(resumed.state, "await_owner", resumed.reason);
});

test("an existing herdr branch blocks acceptance before the run enters accepting", (t) => {
  const { store, core, root } = setup(t);
  create(store, "prefix");
  const run = drive(store, core, "prefix");
  git(root, "branch", "herdr");
  assert.throws(
    () => decide(store, "prefix", run.gate!, "accept", ""),
    /herdr/,
  );
  assert.equal(load(store, "prefix").state, "await_owner");
});

test("an owner can close an attempt whose terminal Core never recorded", (t) => {
  const { store, core } = setup(t);
  core.launch = () => {
    throw Error("launch rejected");
  };
  create(store, "ghost");
  assert.equal(drive(store, core, "ghost").state, "inspection");
  assert.equal(cancel(store, core, "ghost").state, "canceling");
  assert.equal(drive(store, core, "ghost").state, "canceling");
  const r = load(store, "ghost");
  const { token, path } = panelCommand(store.root, core, "prepare").result;
  writeFileSync(
    path,
    JSON.stringify({
      version: 1,
      requestId: "close-ghost",
      projectId: store.projectId,
      command: "close",
      runId: "ghost",
      expectedVersion: r.version,
      reason: "Worker never started",
    }),
  );
  const sent = panelCommand(store.root, core, "send", token);
  assert.ok(sent.ok, JSON.stringify(sent.error));
  assert.equal(sent.result.state, "canceled");
  const closed = load(store, "ghost");
  assert.equal(closed.state, "canceled");
  assert.equal(closed.closed?.reason, "Worker never started");
  assert.ok(closed.closed?.actor);
  assert.doesNotThrow(() => create(store, "next"));
});

test("close refuses an attempt whose terminal is still live", (t) => {
  const { store, core, terminals } = setup(t);
  const launch = core.launch;
  core.launch = (job) => {
    const address = launch(job);
    Object.assign(terminals.get(job.executionId)!, { state: "live" });
    return address;
  };
  core.wait = () => {
    throw Error("timeout");
  };
  create(store, "live");
  const r = drive(store, core, "live");
  assert.equal(r.state, "inspection");
  assert.throws(
    () => close(store, core, "live", r.version, "Looks stuck"),
    /still running/,
  );
  assert.equal(load(store, "live").state, "inspection");
});

test("a conflicting acceptance branch returns the run to the owner instead of blocking the project", (t) => {
  const { store, core, root } = setup(t);
  create(store, "race");
  const run = drive(store, core, "race");
  const accepting = transaction(store.db, () =>
    decide(store, "race", run.gate!, "accept", ""),
  );
  assert.equal(accepting.state, "accepting");
  const branch = accepting.branch!;
  git(root, "branch", branch, run.base);
  const back = drive(store, core, "race");
  assert.equal(back.state, "await_owner");
  assert.equal(back.branch, undefined);
  assert.ok(back.reason!.includes(branch));
  const fresh = load(store, "race");
  const accepted = decide(store, "race", fresh.gate!, "accept", "");
  assert.equal(accepted.state, "accepted");
  assert.equal(accepted.branch, branch + "-2");
  assert.equal(accepted.reason, undefined);
  assert.equal(git(root, "rev-parse", branch), run.base);
  const events = history(store, "race").length;
  assert.equal(finishAcceptance(store, load(store, "race")).state, "accepted");
  assert.equal(history(store, "race").length, events, "No second retention");
});

test("a crash after applying a build but before commit resumes from the recorded worktree", (t) => {
  const { store, core } = setup(t);
  const find = core.find;
  core.find = (job) => (job.stage === "build" ? [] : find(job));
  create(store, "crash");
  const paused = drive(store, core, "crash");
  assert.equal(paused.state, "inspection");
  assert.equal(paused.stage, "build");
  assert.throws(
    () =>
      transaction(store.db, () => {
        consume(store, paused, paused.job!);
        throw Error("crash before commit");
      }),
    /crash before commit/,
  );
  const r = load(store, "crash");
  assert.equal(r.stage, "build");
  assert.notEqual(git(r.work, "rev-parse", "HEAD"), r.workHead);
  core.find = find;
  assert.equal(drive(store, core, "crash").state, "await_owner");
});

test("a build that fails partway leaves a clean worktree that cleanup can remove", (t) => {
  const { store, core } = setup(t);
  const launch = core.launch;
  core.launch = (job) => {
    const address = launch(job);
    if (job.stage === "build") {
      const path = join(job.directory, "result.json");
      const value = JSON.parse(readFileSync(path, "utf8"));
      const body = value.payload ?? value.result ?? value;
      body.edits = [
        ...body.edits,
        { path: "outside-scope.md", content: "stray", executable: false },
      ];
      writeFileSync(path, JSON.stringify(value));
    }
    return address;
  };
  create(store, "empty");
  const r = drive(store, core, "empty");
  assert.equal(r.state, "failed");
  assert.match(r.reason!, /outside the work scope/);
  assert.equal(git(r.work, "status", "--porcelain", "--ignored"), "");
  assert.equal(clean(store, "empty").cleaned, true);
});

test("rework can write a new file the owner names in the feedback", (t) => {
  const { store, core } = setup(t);
  const extra = {
    path: "offline.test.mjs",
    content:
      'import test from "node:test";\ntest("replays offline", () => {});\n',
    executable: false,
  };
  const launch = core.launch;
  core.launch = (job) => {
    const address = launch(job);
    if (job.stage === "build" && job.attempt === 2) {
      const path = join(job.directory, "result.json");
      const value = JSON.parse(readFileSync(path, "utf8"));
      value.payload.edits.push(extra);
      writeFileSync(path, JSON.stringify(value));
    }
    return address;
  };
  create(store, "named");
  const first = drive(store, core, "named");
  assert.ok(!first.scope!.files.includes(extra.path));
  decide(
    store,
    "named",
    first.gate!,
    "rework",
    "Put the offline case in `offline.test.mjs`.",
  );
  const second = drive(store, core, "named");
  assert.equal(second.state, "await_owner", second.reason);
  assert.deepEqual(second.scope!.files, [...first.scope!.files, extra.path]);
  assert.match(second.candidate!.diff, /b\/offline\.test\.mjs/);
  const done = decide(store, "named", second.gate!, "accept", "");
  assert.equal(done.state, "accepted");
});

test("feedback adds only safe paths to the work scope", (t) => {
  const { store } = setup(t);
  create(store, "paths");
  const run = load(store, "paths");
  const add = (feedback: string, files = ["retry.test.mjs"]) =>
    requestedPaths(run, files, feedback).slice(files.length);
  assert.deepEqual(add("Move it (see reminders.mjs), then ./docs/retry.md."), [
    "reminders.mjs",
    "docs/retry.md",
  ]);
  assert.deepEqual(add("Cover and/or e.g. v1.2, retry.test.mjs."), []);
  assert.deepEqual(add("See https://example.com/guide.md first."), []);
  assert.deepEqual(
    add("Edit .env, ../up.mjs, /etc/a.conf, .github/x.yml, secrets.json."),
    [],
  );
  assert.deepEqual(add("Edit Reminders.mjs."), []);
  const full = Array.from({ length: 24 }, (_, i) => "file" + i + ".mjs");
  assert.deepEqual(add("Add another.mjs.", full), []);
});

test("a second driver leaves a run to its live coordinator instead of recording a false inspection", (t) => {
  const { store, core } = setup(t);
  const find = core.find;
  core.find = () => [];
  create(store, "owned");
  register(store, "owned");
  // Another live process holds the run between claim and launch.
  store.db
    .prepare("UPDATE delivery_coordinators SET pid=? WHERE run_id=?")
    .run(process.ppid, "owned");
  const busy = exclusive(store, "owned", () => drive(store, core, "owned"));
  assert.equal(busy.state, "running");
  store.db
    .prepare("UPDATE delivery_coordinators SET pid=NULL WHERE run_id=?")
    .run("owned");
  core.find = find;
  assert.equal(
    exclusive(store, "owned", () => drive(store, core, "owned")).state,
    "await_owner",
  );
  assert.equal(
    store.db
      .prepare("SELECT pid FROM delivery_coordinators WHERE run_id=?")
      .get("owned")?.pid,
    null,
  );
});

test("stage and worker scorers identify the accepted attempt and record it once", (t) => {
  const { root: base, open } = workspace(t);
  const root = join(base, "project");
  seed(root, { factory: true });
  const dir = join(root, ".factory/scorers");
  const source = readFileSync(join(dir, "delivery/scorer.md"), "utf8");
  for (const [name, target, rate, model] of [
    ["Build", "stages: [implement]", 100, "herdr-checks-v1"],
    ["Builder", "workers: [builder]", 100, "herdr-checks-v1"],
    ["Never", "stages: [implement]", 0, "herdr-checks-v1"],
    ["Reviews", "stages: [scope, review]", 100, "judge"],
    ["Second task", "scopeMode: task", 100, "herdr-checks-v1"],
  ] as const) {
    const folder = join(dir, name.toLowerCase().replace(" ", "-"));
    mkdirSync(folder);
    writeFileSync(
      join(folder, "scorer.md"),
      source
        .replace("Delivery efficiency", name)
        .replace("scopeMode: task", target)
        .replace("samplingRate: 100", "samplingRate: " + rate)
        .replace("model: herdr-checks-v1", "model: " + model),
    );
  }
  const store = open(root);
  importFactory(store, resolveFactory(join(root, ".factory")), true);
  const { core } = localCore(process.env);
  create(store, "scored");
  const first = drive(store, core, "scored");
  assert.equal(first.state, "await_owner", first.reason);
  const rejected = first.evidence.build;
  decide(
    store,
    "scored",
    first.gate!,
    "rework",
    "Test an offline replay",
    first.version,
    undefined,
    "defect",
  );
  const second = drive(store, core, "scored");
  decide(store, "scored", second.gate!, "accept", "");
  const done = load(store, "scored");
  const read = () => quality(store, { cohort: "demo" }).cases[0]!;
  const scores = read().scores!;
  const of = (name: string) => scores.filter((s) => s.name === name);
  assert.equal(scores.length, 7);
  const build = {
    stage: "implement",
    worker: "builder",
    attempt: 2,
    evidence: done.evidence.build,
  };
  assert.notEqual(done.evidence.build, rejected);
  assert.deepEqual(of("Build")[0]!.result, { kind: "stage", ...build });
  assert.deepEqual(of("Builder")[0]!.result, { kind: "worker", ...build });
  assert.equal(of("Build")[0]!.label, "clean");
  assert.equal(read().taskScore?.name, "Delivery efficiency");
  assert.equal(read().taskScore?.label, "needs-work");
  assert.equal(of("Second task")[0]!.label, "needs-work");
  assert.equal(of("Never")[0]!.status, "unsampled");
  assert.deepEqual(
    of("Reviews").map((s) => [
      s.status,
      s.result?.kind === "stage" && [s.result.stage, s.result.attempt],
    ]),
    [
      ["disabled", ["scope", 1]],
      ["disabled", ["review", 2]],
    ],
  );
  completed(store, done);
  assert.deepEqual(read().scores, scores);
  assert.equal(
    quality(store, { cohort: "demo" }).scorers.find((s) => s.name === "Build")
      ?.results.length,
    1,
  );
  assert.deepEqual(quality(store).scorers, []);
});

test("a scoped model scorer reads only the selected output and runs once", (t) => {
  const { root: base, open } = workspace(t);
  const root = join(base, "project"),
    binary = join(base, "judge");
  seed(root, { factory: true });
  const file = join(root, ".factory/scorers/delivery/scorer.md");
  writeFileSync(
    file,
    readFileSync(file, "utf8")
      .replace("scopeMode: task", "workers: [builder]")
      .replace("herdr-checks-v1", "offline-judge"),
  );
  const answer = JSON.stringify(
    JSON.stringify({ label: "clean", rationale: "Fixture verified." }),
  );
  execFileSync("/usr/bin/cc", ["-x", "c", "-", "-o", binary], {
    input: `
#include <stdio.h>
#include <string.h>
int main(int argc,char **argv){
 if(argc==2 && !strcmp(argv[1],"--version")){puts("codex-cli fixture");return 0;}
 char text[65537]={0};fread(text,1,65536,stdin);
 if(!strstr(text,"selected build")||!strstr(text,"Mark clean")||strstr(text,"other stage")||strstr(text,"private reason"))return 2;
 FILE *out=fopen("answer.json","w");if(!out)return 3;
 fputs(${answer},out);return fclose(out);
}`,
  });
  const store = open(root);
  mkdirSync(join(store.root, "codex-login"), { mode: 0o700 });
  importFactory(store, resolveFactory(join(root, ".factory")), true);
  const { manifest } = showFactory(store);
  const scorer = manifest.scorers![0]!;
  assert.equal(manifest.scorer, undefined);
  const r = create(store, "judged", demoTask, { binary, auth: "chatgpt" });
  const output = (summary: string) =>
    Buffer.from(JSON.stringify({ payload: { summary } }));
  retain(store, r, "scope", output("other stage"));
  retain(store, r, "build", output("selected build"));
  r.state = "discarded";
  r.reason = "private reason";
  save(store, r, "closed");
  const [result, ...rest] = scoredResults(
    scorer,
    stageResults(store, manifest.blueprint, r),
  );
  assert.deepEqual(rest, []);
  const key = subject(scorer.version, result!);
  append(store, r, "requested", key, {
    version: scorer.version,
    name: scorer.name,
    result,
  });
  const read = () => quality(store).cases[0]!;
  assert.equal(read().scores![0]!.status, "pending");
  for (let i = 0; i < 2; i++) scoreTask(store, r.runId, false, key);
  assert.equal(read().scores!.length, 1);
  assert.equal(read().scores![0]!.label, "clean");
  assert.deepEqual(read().scores![0]!.result, result);
  assert.equal(read().taskScore, undefined);
});
