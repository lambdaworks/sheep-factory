import { workspace } from "../support/checkout.ts";
import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
  appendFileSync,
  readFileSync,
  writeFileSync,
  rmSync,
  renameSync,
} from "node:fs";
import { resolve, join } from "node:path";
import { parse, stringify } from "yaml";
import { benchmarkDemo } from "../../src/benchmark/demo.ts";
import { prepare, type Plan } from "../../src/benchmark/plan.ts";
import { compare } from "../../src/benchmark/report.ts";
import {
  runBenchmark,
  showBenchmark,
  cancelBenchmark,
} from "../../src/benchmark/project.ts";
import { active, importFactory } from "../../src/factory/revisions.ts";
import { resolveFactory } from "../../src/factory/resolve.ts";
import {
  review,
  pendingChanges,
  revisionHistory,
  revisionCommand,
} from "../../src/activation/service.ts";
import { Store } from "../../src/storage/store.ts";
import { save } from "../../src/delivery/records.ts";
import { demoTask } from "../../src/delivery/demo.ts";
import { git } from "../../src/delivery/git.ts";
import { backup, restore } from "../../src/storage/database.ts";

const cli = resolve("src/cli.ts");
function setup(t: TestContext) {
  const { root: dir, open } = workspace(t);
  const demo = benchmarkDemo(join(dir, "repo"));
  const store = open(demo.root),
    home = store.root;
  const cmd = (...args: string[]) =>
    JSON.parse(
      execFileSync(process.execPath, [cli, ...args], {
        env: { ...process.env, SHEEP_FACTORY_HOME: home },
        encoding: "utf8",
      }),
    );
  function both(fn: (resource: string) => void) {
    for (const root of [demo.baseline, demo.candidate])
      fn(join(root, "benchmarks", "records"));
  }
  function revisions() {
    const base = importFactory(store, resolveFactory(demo.baseline)).revision;
    const candidate = importFactory(
      store,
      resolveFactory(demo.candidate),
    ).revision;
    return [candidate, base] as const;
  }
  return { ...demo, store, dir, home, both, revisions, cmd };
}
function modify(file: string, fn: (data: any) => void) {
  const data = parse(readFileSync(file, "utf8"));
  fn(data);
  writeFileSync(file, stringify(data));
}

test("CLI compares an offline instruction edit on two pinned cases, keeps discovery and production separate", (t) => {
  const p = setup(t);
  const baseline = p.cmd("factory", "import", p.baseline, "--bind").revision;
  const candidate = p.cmd("factory", "import", p.candidate).revision;
  writeFileSync("reminders.mjs", "dirty");
  const original = join(p.dir, "original");
  renameSync(p.baseline, original);
  rmSync(p.candidate, { recursive: true });
  const run = p.cmd("benchmark", "run", "a", "records", candidate);
  assert.equal(run.report.verdict, "eligible", JSON.stringify(run.trials));
  assert.equal(run.report.wins, 2);
  assert.equal(run.report.pairs, 2);
  assert.equal(run.report.costUsd, 0);
  assert.deepEqual(run.plan.discoveryIds, ["invoice"]);
  assert.equal(run.trials.length, 8);
  assert.deepEqual(
    run.trials.map((x: any) => x.arm),
    [
      "baseline",
      "candidate",
      "candidate",
      "baseline",
      "candidate",
      "baseline",
      "baseline",
      "candidate",
    ],
  );
  for (const trial of run.trials) {
    assert.equal(trial.commit, p.commit);
    assert.equal(
      trial.inputDigest,
      run.plan.tasks.find((x: any) => x.id === trial.id).inputDigest,
    );
    assert.equal(trial.checks, true);
  }
  assert.equal(readFileSync("reminders.mjs", "utf8"), "dirty");
  assert.equal(git(p.root, "rev-parse", "HEAD"), p.commit);
  assert.equal(active(p.store).activeRevision, baseline);
  assert.deepEqual(p.cmd("benchmark", "list")[0].report, run.report);
  assert.deepEqual(p.cmd("benchmark", "show", "a"), run);
  assert.deepEqual(
    p.cmd("panel", "improve").result.improve.benchmarks[0].report,
    run.report,
  );
  for (const table of ["delivery_events", "improvement_events", "deliveries"])
    assert.equal(p.store.db.prepare("SELECT 1 FROM " + table).get(), undefined);
  const archive = join(p.dir, "archive"),
    root = join(p.dir, "restored");
  backup(p.store.db, p.home, archive);
  restore(archive, root);
  const restored = new Store(root);
  try {
    assert.deepEqual(showBenchmark(restored, "a"), run);
    const approval = review(restored).benchmarks[0]!.approval!;
    assert.ok(approval);
    assert.deepEqual(p.cmd("panel", "snapshot").result.changes, [
      {
        kind: "benchmark",
        id: "a",
        title: run.plan.suite + " · a",
        comparison: run.digest,
      },
    ]);
    const request = {
      version: 1,
      command: "rejectBenchmark",
      requestId: "decline",
      projectId: p.store.projectId,
      experiment: "a",
      proposal: run.decisionKey,
      comparison: run.digest,
      reason: "Needs more cases",
    };
    assert.throws(
      () => revisionCommand(restored, { ...request, reason: "  " }),
      /reason/,
    );
    revisionCommand(restored, request);
    assert.deepEqual(pendingChanges(restored), []);
    assert.throws(() => revisionCommand(restored, approval), /final/);
    assert.equal(active(restored).activeRevision, baseline);
    const json = (request: object) =>
      JSON.parse(
        execFileSync(process.execPath, [cli, "json"], {
          env: { ...process.env, SHEEP_FACTORY_HOME: p.home },
          input: JSON.stringify(request),
          encoding: "utf8",
        }),
      );
    assert.throws(
      () => json(approval),
      (error: any) => JSON.parse(error.stdout).error.code === "conflict",
    );
    assert.equal(active(p.store).activeRevision, baseline);
    renameSync(original, p.baseline);
    const accepted = json(approval);
    assert.equal(accepted.result.revision, candidate);
    assert.equal(resolveFactory(p.baseline).revision, candidate);
    assert.deepEqual(pendingChanges(p.store), []);
    assert.equal(active(p.store).activeRevision, candidate);
    const undo = revisionHistory(p.store).undo!;
    assert.ok(json(undo).ok);
    assert.deepEqual(json(approval), accepted);
    assert.equal(resolveFactory(p.baseline).revision, baseline);
    assert.equal(active(p.store).activeRevision, baseline);
    assert.equal(readFileSync("reminders.mjs", "utf8"), "dirty");
  } finally {
    restored.close();
  }
});

test("rejects leaks, changed judges, unpinned references, missing tasks and changes beyond one body", (t) => {
  const p = setup(t);
  const root = join(p.candidate, "benchmarks/records");
  const file = join(root, "tasks/retry.yaml"),
    saved = readFileSync(file);
  const base = importFactory(p.store, resolveFactory(p.baseline)).revision;
  const validate = () => resolveFactory(p.candidate);
  for (const bad of [
    (data: any) => (data.startingRepoRefs = ["github:example/reminders@HEAD"]),
    (data: any) => (data["x-herdr"].bugId = "BILLING-1"),
    (data: any) =>
      (data.prompt =
        "Keep the original contact when importing an overlapping address book!"),
    (data: any) => (data["x-herdr"].files = ["../bad.mjs"]),
    (data: any) => (data["x-herdr"].files = ["frozen.test.mjs"]),
  ]) {
    modify(file, bad);
    assert.throws(validate);
    writeFileSync(file, saved);
  }
  rmSync(file);
  assert.throws(validate, /every task/);
  writeFileSync(file, saved);
  modify(file, (d) => (d["x-herdr"].checks += "\n// changed"));
  assert.throws(
    () =>
      prepare(
        p.store,
        "records",
        importFactory(p.store, validate()).revision,
        base,
      ),
    /exactly one/,
  );
  writeFileSync(file, saved);
  appendFileSync(
    join(p.candidate, "workers/builder/worker.md"),
    "Also change this.",
  );
  assert.throws(
    () =>
      prepare(
        p.store,
        "records",
        importFactory(p.store, validate()).revision,
        base,
      ),
    /exactly one/,
  );
});

test("guardrails, mixed repeats, unmeasured costs, missing protocol and missing trials", (t) => {
  const p = setup(t);
  const { draft } = prepare(p.store, "records", ...p.revisions());
  const plan: Plan = { ...draft, discoveryIds: [] };
  const good = plan.order.map((slot) => {
    const { commit, inputDigest } = plan.tasks.find((t) => t.id === slot.id)!;
    return {
      ...slot,
      commit,
      inputDigest,
      durationMs: 1,
      costUsd: 0,
      status: "complete" as const,
      checks: true,
      acceptance: slot.arm === "candidate",
    };
  });
  assert.equal(compare(plan, good, "complete").verdict, "eligible");
  assert.equal(
    compare(plan, good.slice(1), "complete").verdict,
    "inconclusive",
  );
  const mixed = compare(
    plan,
    good.map((t, i) => (i === 0 ? { ...t, acceptance: true } : t)),
    "complete",
  );
  assert.equal(mixed.mixed, 1);
  assert.equal(mixed.verdict, "inconclusive");
  assert.equal(
    compare(
      plan,
      good.map((t) => ({ ...t, costUsd: NaN })),
      "complete",
    ).verdict,
    "inconclusive",
  );
  const bad = compare(
    plan,
    good.map((t) => ({ ...t, checks: t.arm === "baseline" })),
    "complete",
  );
  assert.equal(bad.verdict, "blocked");
  assert.equal(bad.checkRegressions.length, 2);
  const loss = compare(
    plan,
    good.map((t) => ({ ...t, acceptance: !t.acceptance })),
    "complete",
  );
  assert.equal(loss.losses, 2);
  assert.equal(loss.verdict, "blocked");
  delete plan.limits.protocol;
  assert.equal(compare(plan, good, "complete").verdict, "exploratory");
});

test("time and trial budgets preserve evidence and prevent reuse after a changed candidate", async (t) => {
  const p = setup(t);
  p.both((dir) =>
    modify(join(dir, "suite.yaml"), (d) =>
      Object.assign(d["x-herdr"], { maxTrials: 1, timeoutMs: 1 }),
    ),
  );
  const [candidate, base] = p.revisions();
  const record = await runBenchmark(
    p.store,
    "timeout",
    "records",
    candidate,
    base,
  );
  assert.equal(record.trials[0]?.status, "timeout");
  assert.equal(record.report.state, "budget");
  assert.equal(record.report.verdict, "inconclusive");
  appendFileSync(
    join(p.candidate, "workers/builder/skills/retry/SKILL.md"),
    "Another rule.",
  );
  await assert.rejects(
    runBenchmark(p.store, "reuse", "records", ...p.revisions()),
    /unseen/,
  );
  assert.deepEqual(showBenchmark(p.store, "timeout"), record);
});

test("cancel interrupts only its own sandbox and keeps prior trials", async (t) => {
  const p = setup(t);
  p.both((dir) => {
    modify(join(dir, "suite.yaml"), (d) =>
      Object.assign(d["x-herdr"], { maxTrials: 2, timeoutMs: 20000 }),
    );
    const path = join(dir, "builder.mjs");
    writeFileSync(
      path,
      readFileSync(path, "utf8").replace(
        "const edits = [];",
        "if(instructions.includes('Keep the first record')) while(true) {}\n const edits=[];",
      ),
    );
  });
  const args = p.revisions();
  const work = runBenchmark(p.store, "stop", "records", ...args);
  const second = runBenchmark(p.store, "keep", "records", ...args);
  const other = new Store(p.home);
  try {
    const timer = setInterval(() => {
      const snapshot = showBenchmark(other, "stop");
      if (snapshot.trials.length === 1 && snapshot.report.state === "running") {
        const { token, path } = p.cmd("panel", "prepare").result;
        writeFileSync(
          path,
          JSON.stringify({
            version: 1,
            requestId: "stop_request",
            projectId: other.projectId,
            command: "cancelBenchmark",
            experiment: "stop",
          }),
        );
        assert.equal(
          p.cmd("panel", "send", token).result.report.state,
          "canceled",
        );
      }
    }, 50);
    t.after(() => clearInterval(timer));
    const canceled = await work;
    clearInterval(timer);
    const kept = showBenchmark(other, "keep");
    cancelBenchmark(other, "keep");
    await second;
    assert.equal(kept.report.state, "running");
    assert.equal(canceled.report.verdict, "canceled");
    assert.equal(canceled.trials[0]?.status, "complete");
    assert.equal(canceled.trials[1]?.status, "canceled");
    assert.deepEqual(cancelBenchmark(other, "stop"), canceled);
    // Identical plans still get one decision each.
    const ended = showBenchmark(other, "keep");
    assert.equal(ended.planDigest, canceled.planDigest);
    assert.notEqual(ended.decisionKey, canceled.decisionKey);
    const decline = (run: typeof canceled, requestId: string) =>
      revisionCommand(other, {
        version: 1,
        command: "rejectBenchmark",
        requestId,
        projectId: other.projectId,
        experiment: run.id,
        proposal: run.decisionKey,
        comparison: run.digest,
        reason: "Canceled",
      });
    decline(canceled, "decline-stop");
    decline(ended, "decline-keep");
    assert.throws(() => decline(ended, "decline-again"), /final/);
  } finally {
    other.close();
  }
});

test("a real guardrail failure blocks gains and the builder sees only public inputs", async (t) => {
  const p = setup(t);
  p.both((dir) => {
    modify(join(dir, "suite.yaml"), (d) => {
      d.tasks = ["retry"];
      Object.assign(d["x-herdr"], { repetitions: 1, maxTrials: 2 });
      d["x-herdr"].protocol.minPairs = 1;
    });
    rmSync(join(dir, "tasks/contacts.yaml"));
    writeFileSync(
      join(dir, "builder.mjs"),
      `
 import fs from "node:fs";
 import assert from "node:assert/strict";
 import {execFileSync} from "node:child_process";
 export default input=>{
 assert.deepEqual(Object.keys(input).sort(),["files","instructions","prompt"]);
 assert.deepEqual(fs.readdirSync(".").sort(),["builder.mjs","input.json"]);
 assert.equal(process.env.CODEX_API_KEY,undefined);
 assert.equal(process.env.SHEEP_FACTORY_HOME,undefined);
 assert.throws(()=>fs.writeFileSync("forged",""));
 assert.throws(()=>fs.readFileSync("../owner"));
 assert.throws(()=>execFileSync(process.execPath,["-v"]));
 const content="export function save(rows,request){return rows[0]??(rows[0]=request)}";
 const edits=input.instructions.includes("Keep the first record")?[{path:"reminders.mjs",content,executable:false}]:[];
 return {edits,summary:"Test regression"};
 };
 `,
    );
  });
  const { report, trials } = await runBenchmark(
    p.store,
    "bad",
    "records",
    ...p.revisions(),
  );
  assert.equal(report.verdict, "blocked", JSON.stringify(trials));
  assert.equal(report.wins, 1);
  assert.deepEqual(report.checkRegressions, ["retry"]);
});

test("an unavailable local commit cannot dispatch and an empty evidence history stays empty", (t) => {
  const p = setup(t);
  p.both((dir) =>
    modify(
      join(dir, "tasks/retry.yaml"),
      (d) =>
        (d.startingRepoRefs = [
          {
            codeForge: "github",
            owner: "example",
            repo: "reminders",
            ref: "f".repeat(40),
          },
        ]),
    ),
  );
  assert.throws(
    () => prepare(p.store, "records", ...p.revisions()),
    /Cannot materialize/,
  );
  assert.deepEqual(p.cmd("benchmark", "list"), []);
});

test("a changed stage prompt is allowed but a delivery with the same bug reserves the holdout", async (t) => {
  const p = setup(t);
  const skill = "workers/builder/skills/retry/SKILL.md";
  writeFileSync(
    join(p.candidate, skill),
    readFileSync(join(p.baseline, skill)),
  );
  appendFileSync(
    join(p.candidate, "stages/implement.md"),
    "\nKeep the first record for each stable ID.\n",
  );
  const [candidate, revision] = p.revisions();
  assert.equal(
    prepare(p.store, "records", candidate, revision).draft.patch.path,
    "stages/implement.md",
  );
  save(
    p.store,
    {
      projectId: p.store.projectId,
      runId: "elsewhere",
      revision,
      version: 0,
      root: p.root,
      base: p.commit,
      work: p.root,
      workHead: p.commit,
      stage: "scope",
      adapter: "codex",
      attempt: 1,
      limit: 3,
      state: "running",
      evidence: {},
      task: { ...demoTask, bugId: "CONTACTS-1" },
    },
    "queued",
  );
  await assert.rejects(
    runBenchmark(p.store, "overlap", "records", candidate, revision),
    /contacts overlaps/,
  );
  assert.deepEqual(p.cmd("benchmark", "list"), []);
});
