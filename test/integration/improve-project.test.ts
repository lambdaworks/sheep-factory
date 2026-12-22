import { workspace } from "../support/checkout.ts";
import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { writeFileSync, rmSync, readFileSync, cpSync } from "node:fs";
import { join } from "node:path";
import { spawn, spawnSync, execFileSync } from "node:child_process";
import { create, cancel, drive } from "../../src/delivery/engine.ts";
import { review, revisionHistory } from "../../src/activation/service.ts";
import { envelope } from "../../src/commands.ts";
import { fileURLToPath } from "node:url";
import { Store } from "../../src/storage/store.ts";
import { backup, restore, transaction } from "../../src/storage/database.ts";
import { hash } from "../../src/digest.ts";
import { demoTask, seed } from "../../src/delivery/demo.ts";
import {
  load,
  save,
  retain,
  openGate,
  type Run,
} from "../../src/delivery/records.ts";
import { predict } from "../../src/quality/events.ts";
import {
  active,
  importFactory,
  showFactory,
} from "../../src/factory/revisions.ts";
import { resolveFactory } from "../../src/factory/resolve.ts";
import {
  draft,
  improve,
  replay,
  reject,
  showProposal,
} from "../../src/improve/project.ts";
import { illustration } from "../../src/improve/replay.ts";
import { panelCommand } from "../../src/panel/bridge.ts";
import { localCore } from "../support/core.ts";

function setup(t: TestContext) {
  const { root, cwd, open } = workspace(t);
  const repo = join(root, "repo"),
    source = join(repo, ".factory");
  const { base } = seed(repo);
  cpSync("examples/reminders", source, { recursive: true });
  const config = join(source, "factory.yaml");
  const pinned = readFileSync(config, "utf8");
  const resolved = resolveFactory(source);
  const store = open(repo);
  const { revision } = importFactory(store, resolved, true);
  function add(
    runId: string,
    outcome = "defect",
    title = runId,
    adapter: Run["adapter"] = "codex",
    bugId?: string,
    taskType = "Fix",
  ) {
    const binding = active(store);
    const revision = binding.activeRevision!;
    const check = {
      exit: 0,
      log: "pass",
      durationMs: 5,
      argv: ["node", "--test"],
      nodeVersion: process.version,
    };
    const run: Run = {
      projectId: store.projectId,
      runId,
      version: 0,
      revision,
      factoryGeneration: binding.generation,
      root: repo,
      base,
      work: repo,
      workHead: base,
      adapter,
      attempt: 1,
      limit: 3,
      task: { ...demoTask, task: title, bugId },
      stage: "review",
      state: "running",
      taskType,
      measurement: {
        threshold: showFactory(store, revision).manifest.settings
          .shadowThreshold,
        rate: 100,
        version: "checks-v1",
      },
      evidence: {},
    };
    transaction(store.db, () => {
      save(store, run, "queued");
      for (const key of [
        "scope",
        "build",
        "regression",
        "check",
        "patch",
        "review",
      ])
        retain(store, run, key, Buffer.from(runId + key));
      run.candidate = {
        base,
        commit: base,
        tree: base,
        diff: runId + "patch",
        digest: hash(runId),
        tests: ["retry.test.mjs"],
      };
      run.check = check;
      run.regression = { ...check, exit: 1 };
      run.review = {
        summary: "Reviewed",
        findings: [{ severity: "note", evidence: "edge case" }],
      };
      openGate(run);
      save(store, run, "review_completed");
    });
    predict(store, run);
    if (outcome !== "pending") {
      run.state = outcome === "good" ? "accepted" : "discarded";
      run.decision = {
        actor: "owner",
        action: outcome === "good" ? "accept" : "discard",
        reasonKind: outcome,
        reason: "Duplicate save.",
      };
      transaction(store.db, () =>
        save(store, run, "owner_" + run.decision!.action),
      );
    }
    return run;
  }
  const cli = (...args: string[]) =>
    JSON.parse(
      execFileSync(
        process.execPath,
        [join(cwd, "src/cli.ts"), "improve", ...args],
        {
          encoding: "utf8",
          env: { ...process.env, SHEEP_FACTORY_HOME: store.root },
        },
      ),
    );
  const { core } = localCore();
  const send = (command: string, data: object, requestId = command) => {
    const { token, path } = panelCommand(store.root, core, "prepare").result;
    writeFileSync(
      path,
      JSON.stringify({
        command,
        requestId,
        version: 1,
        projectId: store.projectId,
        ...data,
      }),
    );
    return panelCommand(store.root, core, "send", token);
  };
  return {
    store,
    root,
    source,
    config,
    pinned,
    add,
    revision,
    cli,
    core,
    send,
  };
}

test("an explicit, pinned comparison preserves earlier reports, ignores overlapping cases and never activates", (t) => {
  const {
    store,
    root,
    source,
    config,
    pinned,
    add,
    revision,
    cli,
    core,
    send,
  } = setup(t);
  add("demo", "defect", "example", "demo");
  add("first", "defect", "Save twice!", "codex", "ISSUE-2");
  add("counter", "good");
  const before = active(store);
  const panel = panelCommand(store.root, core, "improve").result.improve;
  const pattern = panel.patterns[0];
  assert.equal(panel.monitor.reviewed, 2);
  assert.equal(panel.monitor.labeled, 2);
  assert.equal(panel.monitor.revision, revision);
  assert.equal(panel.monitor.target, 9.1);
  assert.equal(pattern.population, 2);
  assert.deepEqual(pattern.counterexamples, ["counter"]);
  assert.deepEqual(pattern.falsePositives, ["first"]);
  assert.equal(pattern.automatic, false);
  const args = { pattern: pattern.patternId, protocol: illustration };
  const receipt = send("draft", args);
  assert.ok(receipt.ok, JSON.stringify(receipt));
  assert.deepEqual(send("draft", args), receipt);
  assert.equal(
    send("draft", { ...args, protocol: null }).error?.code,
    "conflict",
  );
  const key = receipt.result.proposal;
  const item = cli("show", key);
  assert.equal(item.draft.revision, revision);
  assert.match(
    item.draft.patch,
    /-  shadowThreshold: 8.8\n\+  shadowThreshold: 9.1/,
  );
  assert.equal(readFileSync(config, "utf8"), pinned);
  writeFileSync(config, pinned.replace("8.8", "9.1"));
  assert.equal(resolveFactory(source).revision, item.draft.candidate);
  rmSync(source, { recursive: true });
  add("variant", "defect", "SAVE  twice");
  add("alternative", "defect", "Retry duplication", "codex", "issue-2");
  add("unknown", "scope");
  for (let i = 0; i < 9; i++) add("future" + i);
  const first = cli("compare", key);
  assert.equal(first.pairs, 9);
  assert.equal(first.status, "inconclusive");
  assert.equal(first.excluded.length, 3);
  assert.equal(first.candidateDigest, item.draft.candidate);
  assert.equal(replay(store, key).comparison, first.digest);
  for (let i = 9; i < 20; i++) add("future" + i);
  const next = send("compare", { proposal: key });
  assert.ok(next.ok);
  const reports = showProposal(store, key).comparisons;
  assert.equal(reports.length, 2);
  assert.deepEqual(reports[0], first);
  assert.equal(reports[1]?.status, "eligible");
  assert.equal(reports[1]?.reduction, 20);
  assert.equal(send("activate", { proposal: key }).error?.code, "unsupported");
  assert.deepEqual(active(store), before);
  assert.equal(
    store.db.prepare("SELECT count(*) n FROM factory_imports").get()?.n,
    1,
  );
  const copy = join(root, "backup"),
    dest = join(root, "restore");
  backup(store.db, store.root, copy);
  restore(copy, dest);
  const restored = new Store(dest);
  try {
    assert.deepEqual(showProposal(restored, key).comparisons, reports);
  } finally {
    restored.close();
  }
});
test("rejection suppresses repeated discovery until a new supporting task appears", (t) => {
  const { store, add, send } = setup(t);
  for (let i = 0; i < 10; i++) add("task" + i);
  const pattern = improve(store).patterns[0]!;
  assert.equal(pattern.automatic, true);
  const { proposal } = draft(store, pattern.patternId);
  const { comparison } = replay(store, proposal);
  assert.equal(
    showProposal(store, proposal).comparisons[0]?.status,
    "exploratory",
  );
  assert.ok(comparison);
  assert.throws(() => reject(store, proposal, " "));
  assert.ok(send("reject", { proposal, reason: "Wrong tradeoff" }).ok);
  assert.throws(() => replay(store, proposal), /rejected/);
  assert.throws(() => draft(store, pattern.patternId), /Rejected/);
  add("more-good", "good");
  assert.ok(improve(store).patterns[0]?.suppressed);
  add("new-failure");
  const next = improve(store).patterns[0]!;
  assert.equal(next.suppressed, false);
  assert.equal(next.priorReason, "Wrong tradeoff");
  assert.notEqual(draft(store, next.patternId).proposal, proposal);
  assert.throws(
    () => store.db.exec("DELETE FROM improvement_events"),
    /immutable/,
  );
});
test("open gates stay blind, missing evidence blocks comparison and a stale base cannot replay", (t) => {
  const { store, add } = setup(t);
  const run = add("closed");
  const pattern = improve(store).patterns[0]!;
  const { proposal } = draft(store, pattern.patternId);
  add("pending", "pending");
  assert.ok(!JSON.stringify(improve(store)).includes("pending"));
  store.db.exec("UPDATE factory_bindings SET generation=2");
  assert.throws(() => replay(store, proposal), /stale/);
  store.db.exec("UPDATE factory_bindings SET generation=1");
  rmSync(join(store.root, "objects", run.evidence.patch!));
  assert.throws(() => replay(store, proposal), /evidence/);
});

function eligible(t: TestContext) {
  const p = setup(t);
  p.add("initial");
  const pattern = improve(p.store).patterns[0]!;
  const { proposal } = draft(p.store, pattern.patternId, {
    ...illustration,
    minPairs: 2,
    observationWindow: 3,
    minReduction: 1,
  });
  p.add("second");
  const old = replay(p.store, proposal);
  const last = p.add("third");
  replay(p.store, proposal);
  const approval = review(p.store).proposals[0]!.approval!;
  assert.ok(approval);
  const submit = (data: object) => envelope(p.store, p.core, data);
  const failure = (data: object) => {
    const response = submit(data);
    assert.equal(response.ok, false);
    return response.error;
  };
  return { ...p, proposal, approval, old, last, submit, failure };
}
test("queued A B C pin revisions 1 2 1 across approval, undo and delayed retries", (t) => {
  const {
    store,
    core,
    send,
    revision,
    approval,
    proposal,
    config,
    pinned,
    submit,
    failure,
    cli,
  } = eligible(t);
  const pending = panelCommand(store.root, core, "snapshot").result.changes;
  assert.deepEqual(pending, [
    {
      kind: "threshold",
      id: proposal,
      comparison: approval.comparison,
      title: review(store).proposals[0]!.draft.title,
    },
  ]);
  assert.deepEqual(
    panelCommand(store.root, core, "improve").result.changes,
    pending,
  );
  const A = create(store, "A");
  assert.equal(A.factoryGeneration, 1);
  const first = send("approve", approval);
  assert.ok(first.ok, JSON.stringify(first));
  const candidate = first.result.revision;
  const revisions = panelCommand(store.root, core, "revisions").result;
  assert.deepEqual(revisions.changes, []);
  assert.equal(revisions.history.activeRevision, candidate);
  assert.deepEqual(active(store), { activeRevision: candidate, generation: 2 });
  assert.equal(readFileSync(config, "utf8"), pinned.replace("8.8", "9.1"));
  assert.equal(load(store, "A").revision, revision);
  assert.throws(() => reject(store, proposal, "race"), /final/);
  cancel(store, core, "A");
  const B = create(store, "B");
  assert.equal(B.measurement?.threshold, 9.1);
  const undo = cli("history").undo;
  assert.equal(revisionHistory(store).latestImport, revision);
  assert.throws(
    () =>
      transaction(store.db, () => {
        store.db
          .prepare(
            "UPDATE factory_bindings SET generation=generation+1 WHERE project_id=?",
          )
          .run(store.projectId);
        assert.equal(failure(undo).code, "stale");
        assert.equal(active(store).activeRevision, candidate);
        throw Error("rollback test");
      }),
    /rollback test/,
  );
  const undone = submit(undo);
  assert.ok(undone.ok, JSON.stringify(undone));
  assert.equal(readFileSync(config, "utf8"), pinned);
  assert.equal(load(store, "B").revision, candidate);
  cancel(store, core, "B");
  const C = create(store, "C");
  assert.deepEqual(
    [A.revision, B.revision, C.revision],
    [revision, candidate, revision],
  );
  assert.equal(C.factoryGeneration, 3);
  assert.equal(C.measurement?.threshold, 8.8);
  assert.deepEqual(submit(approval), first);
  assert.equal(failure({ ...approval, comparison: "other" }).code, "conflict");
  assert.deepEqual(submit(undo), undone);
  assert.equal(failure({ ...undo, requestId: "stale" }).code, "stale");
  assert.equal(failure({ ...approval, requestId: "new" }).code, "stale");
  assert.equal(active(store).generation, 3);
  assert.equal(revisionHistory(store).history.length, 2);
  assert.equal(revisionHistory(store).undo, null);
  assert.equal(improve(store).patterns[0]?.open, null);
  const file = join(store.root, "objects", revision);
  rmSync(file);
  assert.equal(drive(store, core, "C").state, "inspection");
  cancel(store, core, "C");
});

test("monitoring counts comparable cases, alerts on extra holds and checks undo evidence", (t) => {
  const { store, approval, add, submit, revision } = eligible(t);
  assert.ok(submit(approval).ok);
  const status = () => revisionHistory(store).history[0]!.followup!;
  assert.equal(status().before.count, 3);
  assert.equal(status().window, 3);
  assert.equal(status().status, "pending");
  add("out-of-scope", "good", "unrelated", "codex", undefined, "Docs");
  add("demo-only", "good", "demo", "demo");
  add("good-held", "good");
  assert.equal(status().after.count, 1);
  assert.equal(status().status, "pending");
  add("after-defect");
  assert.equal(status().status, "regression");
  assert.deepEqual(status().alerts[0]?.cases, ["good-held"]);
  add("third-after");
  assert.equal(status().after.count, 3);
  assert.equal(status().status, "regression");
  const undo = revisionHistory(store).undo!;
  const path = join(store.root, "objects", revision);
  const bytes = readFileSync(path);
  rmSync(path);
  assert.equal(revisionHistory(store).missingUndo, revision);
  assert.equal(revisionHistory(store).undo, null);
  assert.equal(submit(undo).ok, false);
  writeFileSync(path, bytes);
  assert.ok(submit(undo).ok);
  assert.equal(
    revisionHistory(store).history[1]?.followup?.status,
    "regression",
  );
});

test("approval requires exact reviewed policy, target, latest evidence and generation", (t) => {
  const { store, approval, submit, old, revision, last, add, failure } =
    eligible(t);
  for (const overwrite of [
    { comparison: old.comparison },
    { candidate: revision },
    { protocol: { ...illustration, minReduction: 0 } },
    { field: "workerDefaults.model" },
    { actor: "someone" },
    { generation: 2 },
    { projectId: "other" },
  ])
    assert.equal(submit({ ...approval, ...overwrite }).ok, false);
  const file = join(store.root, "objects", last.evidence.review!);
  const bytes = readFileSync(file);
  rmSync(file);
  assert.equal(submit(approval).ok, false);
  writeFileSync(file, bytes);
  add("later");
  assert.match(failure(approval).message, /Compare again/);
  assert.equal(active(store).generation, 1);
  assert.equal(revisionHistory(store).history.length, 0);
});

test("crash during receipt insertion rolls back the switch and a lost response replays once", (t) => {
  const { store, approval, submit, revision, root } = eligible(t);
  const url = (name: string) =>
    new URL("../../src/" + name + ".ts", import.meta.url).href;
  const program = `
 import {Store} from "${url("storage/store")}";
 import {revisionCommand} from "${url("activation/service")}";
 const store=new Store(process.env.SHEEP_FACTORY_HOME);
 if(process.argv[1]==="before"){
 store.db.function("interrupt",()=>process.exit(77));
 store.db.exec("CREATE TEMP TRIGGER interrupt BEFORE INSERT ON receipts BEGIN SELECT interrupt(); END;");
 }
 revisionCommand(store,${JSON.stringify(approval)});
 process.exit(78);`;
  const crash = (step: string) =>
    spawnSync(process.execPath, ["--input-type=module", "-e", program, step], {
      env: { ...process.env, SHEEP_FACTORY_HOME: store.root },
      encoding: "utf8",
    });
  const before = crash("before");
  assert.equal(before.status, 77, before.stderr);
  assert.deepEqual(active(store), { activeRevision: revision, generation: 1 });
  assert.equal(revisionHistory(store).history.length, 0);
  const after = crash("after");
  assert.equal(after.status, 78, after.stderr);
  assert.ok(submit(approval).ok);
  assert.equal(active(store).generation, 2);
  assert.equal(revisionHistory(store).history.length, 1);
  assert.throws(
    () => store.db.exec("DELETE FROM revision_events"),
    /immutable/,
  );
  const archive = join(root, "archive"),
    copy = join(root, "copy");
  backup(store.db, store.root, archive);
  restore(archive, copy);
  const restored = new Store(copy);
  try {
    assert.deepEqual(revisionHistory(restored), revisionHistory(store));
  } finally {
    restored.close();
  }
});

test("concurrent panel rejection and CLI approval serialize to exactly one final decision", async (t) => {
  const { store, approval, proposal } = eligible(t);
  function send(args: string[], data: object) {
    return new Promise<any>((resolve, reject) => {
      const child = spawn(
        process.execPath,
        [fileURLToPath(new URL("../../src/cli.ts", import.meta.url)), ...args],
        { env: { ...process.env, SHEEP_FACTORY_HOME: store.root } },
      );
      let output = "";
      child.stdout.on("data", (chunk) => (output += chunk));
      child.on("error", reject);
      child.on("close", () => {
        try {
          resolve(JSON.parse(output));
        } catch (e) {
          reject(e);
        }
      });
      child.stdin.end(JSON.stringify(data));
    });
  }
  const [accept, decline] = await Promise.all([
    send(["json"], approval),
    send(["panel", "send"], {
      projectId: store.projectId,
      version: 1,
      requestId: "decline",
      proposal,
      command: "reject",
      reason: "Prefer baseline",
    }),
  ]);
  assert.equal(
    Number(accept.ok) + Number(decline.ok),
    1,
    JSON.stringify([accept, decline]),
  );
  assert.equal(active(store).generation, accept.ok ? 2 : 1);
  assert.equal(!!showProposal(store, proposal).rejection, decline.ok);
  assert.equal(revisionHistory(store).history.length, 1);
});

test("repository approval checks evidence and disk before saving, then activates the saved candidate once", (t) => {
  const { store, send, revision, config, pinned, approval, source } =
    eligible(t);
  const input = {
    source: revision,
    base: revision,
    generation: 1,
    mode: "decision",
    token: null,
    edits: [],
    decision: approval,
  };
  const reviewed = send("reviewFactory", input);
  assert.ok(reviewed.ok, JSON.stringify(reviewed));
  const { comparison, candidate } = reviewed.result;
  assert.equal(candidate, approval.candidate);
  writeFileSync(config, pinned + "\n# owner's edit\n");
  assert.equal(send("reviewFactory", input).result.blocked, true);
  const save = { ...input, candidate, comparison, saveOnly: true };
  assert.equal(send("activateFactory", save, "stale").ok, false);
  writeFileSync(config, pinned);
  const saved = send("activateFactory", save, "save");
  assert.ok(saved.ok, JSON.stringify(saved));
  assert.equal(active(store).activeRevision, revision);
  assert.equal(resolveFactory(source).revision, candidate);
  const disk = {
    source: revision,
    base: revision,
    generation: 1,
    mode: "disk",
    token: null,
    edits: [],
  };
  const pending = send("reviewFactory", disk);
  assert.equal(pending.result.kind, "approve");
  const accepted = send(
    "activateFactory",
    { ...disk, candidate, comparison: pending.result.comparison },
    "accept",
  );
  assert.ok(accepted.ok, JSON.stringify(accepted));
  assert.equal(accepted.result.kind, "approve");
  assert.equal(active(store).activeRevision, candidate);
  assert.equal(revisionHistory(store).history.length, 1);
});

function savedDecision(t: TestContext, after: "reject" | "revert") {
  {
    const {
      store,
      send,
      submit,
      revision,
      config,
      pinned,
      approval,
      proposal,
    } = eligible(t);
    const input = {
      source: revision,
      base: revision,
      generation: 1,
      mode: "decision",
      token: null,
      edits: [],
      decision: approval,
    };
    const { comparison, candidate } = send("reviewFactory", input).result;
    const saved = send(
      "activateFactory",
      { ...input, candidate, comparison, saveOnly: true },
      "save",
    );
    assert.ok(saved.ok, JSON.stringify(saved));
    const decision = () =>
      store.db
        .prepare("SELECT decision FROM factory_checkout WHERE project_id=?")
        .get(store.projectId)?.decision;
    assert.ok(decision());
    if (after === "reject") {
      const declined = send(
        "reject",
        { proposal, reason: "Prefer baseline" },
        "decline-saved",
      );
      assert.ok(declined.ok, JSON.stringify(declined));
      assert.equal(decision(), null);
      return;
    }
    writeFileSync(config, pinned);
    const approved = submit(approval);
    assert.ok(approved.ok, JSON.stringify(approved));
    assert.equal(active(store).activeRevision, approval.candidate);
    assert.equal(decision(), null);
  }
}
test("a decision saved to the checkout is cleared when its proposal is rejected", (t) =>
  savedDecision(t, "reject"));
test("a decision saved to the checkout stops blocking JSON decisions once its files are reverted", (t) =>
  savedDecision(t, "revert"));
