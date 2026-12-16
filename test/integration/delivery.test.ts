import { workspace } from "../support/checkout.ts";
import { localCore } from "../support/core.ts";
import { grant, remote, serve } from "../../src/machine/remote.ts";
import { createStarter } from "../../src/factory/starter.ts";
import { deliveryCommand } from "../../src/delivery/cli.ts";
import { quality, qualityCommand } from "../../src/quality/report.ts";
import { seal } from "../../src/quality/events.ts";
import { fileURLToPath } from "node:url";
import { requireCodex } from "../../src/delivery/codex.ts";
import { panelCommand } from "../../src/panel/bridge.ts";
import { backup, restore, cleanup } from "../../src/storage/database.ts";
import { envelope } from "../../src/commands.ts";
import { result } from "../../src/delivery/protocol.ts";
import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
  symlinkSync,
  mkdirSync,
  rmSync,
  writeFileSync,
  readFileSync,
} from "node:fs";
import { join, dirname } from "node:path";
import { Store } from "../../src/storage/store.ts";
import type { Terminal } from "../../src/runtime/core.ts";
import { importFactory, bindFactory } from "../../src/factory/revisions.ts";
import { resolveFactory } from "../../src/factory/resolve.ts";
import { demoTask, demoEdits, seed } from "../../src/delivery/demo.ts";
import { git } from "../../src/delivery/git.ts";
import {
  create,
  drive,
  decide,
  cancel,
  clean,
} from "../../src/delivery/engine.ts";
import { load, history } from "../../src/delivery/records.ts";

function setup(t: TestContext, env = process.env) {
  const { root: base, open } = workspace(t);
  const root = join(base, "project");
  seed(root);
  const input = resolveFactory("examples/reminders");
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
  assert.throws(() => create(store, "another"), /owns/);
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
  assert.equal(clean(store, "fix").cleaned, true);
});

test("worktree edits, branch collisions and missing evidence block acceptance", (t) => {
  const { store, core, root } = setup(t);
  create(store, "risk");
  const run = drive(store, core, "risk");
  const gate = run.gate!;
  const accept = () => decide(store, "risk", gate, "accept", "");
  git(root, "branch", "herdr/risk");
  assert.throws(accept, /branch already exists/);
  assert.equal(git(root, "rev-parse", "herdr/risk"), run.base);
  const file = join(run.work, "reminders.mjs");
  const bytes = readFileSync(file);
  writeFileSync(file, "unexpected edits");
  assert.throws(accept, /worktree changed/);
  writeFileSync(file, bytes);
  rmSync(join(store.root, "objects", run.evidence.check!));
  assert.throws(accept, /Missing or changed/);
  assert.equal(
    decide(store, "risk", gate, "discard", "Lost evidence").state,
    "discarded",
  );
  writeFileSync(file, "user edits");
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
  assert.throws(() => create(store, "blocked"), /owns/);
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
  assert.throws(
    () =>
      create(store, "traversal", {
        task: "bug",
        acceptance: "case",
        files: ["../a"],
        seconds: 3,
      }),
    /relative/,
  );
});

test("Start delivery normalizes project file names before saving the approved scope", (t) => {
  const { root, store } = setup(t);
  const files = ["./reminders.mjs", join(root, "test cases/retry.test.mjs")];
  const run = create(store, "paths", { ...demoTask, files });
  assert.deepEqual(load(store, run.runId).task.files, [
    "reminders.mjs",
    "test cases/retry.test.mjs",
  ]);
  assert.equal(files[0], "./reminders.mjs");
});

test("Allowed writes identifies the invalid entry and refuses unsafe or ambiguous scopes before queuing", (t) => {
  const { root, store } = setup(t);
  mkdirSync(join(root, "lib"));
  symlinkSync(dirname(root), join(root, "linked"));
  for (const [file, reason] of [
    ["*.test.mjs", /wildcard.*retry.test.mjs/i],
    ["lib", /directory/i],
    ["lib/", /file/i],
    ["../outside", /relative/i],
    [root + "-other/file", /inside/i],
    [root + "/lib/../file", /relative/i],
    ["./.git/config", /hidden/i],
    ["linked/file", /linked/i],
    ["./reminders.mjs", /duplicate/i],
    ["reminders.mjs/sub", /directory/i],
  ] as const) {
    assert.throws(
      () =>
        create(store, "invalid", {
          ...demoTask,
          files: ["reminders.mjs", file, "retry.test.mjs"],
        }),
      (err: Error) => {
        assert.match(err.message, /Allowed writes.*2/);
        assert.match(err.message, reason);
        return true;
      },
    );
  }
  assert.equal(
    store.db.prepare("SELECT count(*) AS n FROM deliveries").get()?.n,
    0,
  );
});

for (const auth of ["api-key", "chatgpt"] as const)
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
      files: demoTask.files,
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
        if(!strcmp(argv[argc-1],"--device-auth")){
          FILE *f=fopen(marker,"w");
          if(!f)return 9;
          fputs("offline-login-marker",f);
          return fclose(f);
        }
        if(!fopen(marker,"r")){fputs("Not logged in",stderr);return 1;}
        fputs("Logged in using ChatGPT",stderr);return 0;
      }
      if(argc<10 || strcmp(argv[1],"exec") || strcmp(argv[argc-1],"-"))return 1;
      if(${auth === "chatgpt" ? 1 : 0}){
        if(key || !fopen(marker,"r"))return 10;
      }else if(!key || strcmp(key,"fixture-key") || fopen(marker,"r"))return 11;
      char prompt[65536]={0},schema[8192]={0};
      fread(prompt,1,sizeof(prompt)-1,stdin);
      if(strstr(prompt,"Propose the smallest")){
        if(!strstr(prompt,"reminders.mjs") || strstr(prompt,"rows.push"))return 12;
        FILE *plan=fopen("answer.json","w");
        fputs(${answer({ files: demoTask.files, reason: "Fix reminder retries and test them." })},plan);
        return fclose(plan);
      }
      if(!strstr(prompt,"reminders.mjs") || !strstr(prompt,"retry.test.mjs"))return 2;
      FILE *in=fopen("schema.json","r");
      fread(schema,1,sizeof(schema)-1,in);
      FILE *out=fopen("answer.json","w");
      fputs(strstr(schema,"routes")?${answer(scope)}:strstr(schema,"edits")?${answer(build)}:${answer(review)},out);
      return fclose(out);
    }
  `,
    });
    const override = process.env.HERDR_FACTORY_CODEX;
    t.after(() => {
      if (override === undefined) delete process.env.HERDR_FACTORY_CODEX;
      else process.env.HERDR_FACTORY_CODEX = override;
    });
    process.env.HERDR_FACTORY_CODEX = binary;
    core.codexCredential = () =>
      auth === "chatgpt" ? "missing" : "configured";
    if (auth === "chatgpt") {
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
      assert.match(blocked.error!.message, /delivery login/);
      assert.equal(
        store.db.prepare("SELECT count(*) AS n FROM deliveries").get()?.n,
        0,
      );
      const cli = fileURLToPath(new URL("../../src/cli.ts", import.meta.url));
      const output = execFileSync(
        process.execPath,
        [cli, "delivery", "login"],
        {
          env: { ...process.env, HERDR_FACTORY_HOME: store.root },
          encoding: "utf8",
        },
      );
      assert.equal(JSON.parse(output).factoryLogin, "signed-in");
    }
    const adapter = requireCodex(store, core);
    assert.equal(adapter.auth, auth);
    const snapshot = panelCommand(store.root, core, "snapshot").result;
    core.planFiles = (cwd, input) =>
      JSON.parse(
        execFileSync(
          process.execPath,
          [
            fileURLToPath(
              new URL("../../src/delivery/file-planner.ts", import.meta.url),
            ),
          ],
          {
            cwd,
            input: JSON.stringify(input),
            encoding: "utf8",
            env: { ...process.env, CODEX_API_KEY: "fixture-key" },
          },
        ),
      );
    const plan = panelCommand(store.root, core, "prepare").result;
    writeFileSync(
      plan.path,
      JSON.stringify({
        version: 1,
        command: "suggestFiles",
        requestId: "suggest",
        projectId: store.projectId,
        runId: "mock",
        expectedVersion: 0,
        base: snapshot.base,
        revision: snapshot.activeRevision,
        generation: snapshot.generation,
        adapter: "codex",
        taskType: "Bug fix",
        task: { ...demoTask, files: [] },
        daily: null,
      }),
    );
    const suggested = panelCommand(store.root, core, "send", plan.token);
    assert.ok(suggested.ok, suggested.error?.message);
    assert.deepEqual(suggested.result.files, demoTask.files);
    assert.deepEqual(suggested.result.added, ["retry.test.mjs"]);
    assert.equal(suggested.result.auth, auth);
    assert.equal(store.db.prepare("SELECT 1 FROM deliveries").get(), undefined);
    create(
      store,
      "mock",
      { ...demoTask, files: ["./reminders.mjs", join(root, "retry.test.mjs")] },
      adapter,
    );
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

  // Simulate an unavailable score store when the candidate arrives.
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
  const flag = process.env.HERDR_FACTORY_SCORING;
  try {
    process.env.HERDR_FACTORY_SCORING = "off";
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
    if (flag === undefined) delete process.env.HERDR_FACTORY_SCORING;
    else process.env.HERDR_FACTORY_SCORING = flag;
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

  const starter = createStarter(other, {
    name: "Other",
    model: "gpt-6.2-sol",
    maxAttempts: 2,
    shadowThreshold: 9,
  });
  bindFactory(other, starter.revision);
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
