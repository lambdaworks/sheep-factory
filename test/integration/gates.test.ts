import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { join } from "node:path";
import { existsSync, writeFileSync, readFileSync, mkdirSync } from "node:fs";
import { workspace } from "../support/checkout.ts";
import { branchFixture } from "../support/blueprint.ts";
import { localCore } from "../support/core.ts";
import { seed, demoTask } from "../../src/delivery/demo.ts";
import { resolveFactory } from "../../src/factory/resolve.ts";
import { importFactory } from "../../src/factory/revisions.ts";
import { create, drive, decide } from "../../src/delivery/engine.ts";
import { prepare, consume } from "../../src/delivery/stages.ts";
import { load, type Run, verifyEvidence } from "../../src/delivery/records.ts";
import { screenshot } from "../support/screenshot.ts";
import { answerGate } from "../../src/delivery/gates.ts";
import { preflight } from "../../src/panel/preflight.ts";
import { snapshot } from "../../src/panel/snapshot.ts";
import { eventAccess, eventTriggers } from "../../src/machine/events.ts";
import { configure, schedules } from "../../src/machine/schedules.ts";
import { visualFactory } from "../../src/factory/visual.ts";
import { envelope } from "../../src/commands.ts";

function fixture(t: TestContext, gates = true, bind = true) {
  const { root, open } = workspace(t),
    project = join(root, "project");
  const { base } = seed(project, { factory: true });
  const { factory, config, yaml } = branchFixture(project);
  if (gates)
    writeFileSync(
      config,
      yaml
        .replace(
          "prompt: Choose the next step.",
          `prompt: Choose the next step.
      gates:
        Strategy: {prompt: "Which approach?", outputs: Investigate or Implement}
        Migration: {when: Never for this fix, prompt: "Migrate?", outputs: Yes or no}
        Case: {prompt: "What should pass?", outputs: A regression case}`,
        )
        .replace(
          "A retry can duplicate a reminder.",
          'Gate "Strategy" = "Investigate"',
        )
        .replace("The bug is reproducible.", 'Gate "Strategy" = "Implement"'),
    );
  mkdirSync(join(factory, "automations", "notes"), { recursive: true });
  writeFileSync(
    join(factory, "automations", "notes", "automation.md"),
    '---\nstage: summarize\ntriggers:\n  - {provider: custom, event: release.ready}\n  - {provider: schedule, event: cron_fired, schedule: {cron: "0 1 * * *"}}\n---\nReport on the fix.\n',
  );
  const store = open(project),
    { revision } = importFactory(store, resolveFactory(factory), bind);
  return {
    store,
    other: () => open(project),
    ...localCore(),
    base,
    revision,
    config,
    factory,
  };
}
function message(r: Run, answer: string, requestId: string) {
  return {
    version: 1,
    command: "answer",
    requestId,
    projectId: r.projectId,
    runId: r.runId,
    expectedVersion: r.version,
    gate: r.pendingGate,
    answer,
  };
}
test("ordered decisions survive reopen, bind to evidence and route on the first answer exactly once", (t) => {
  const { store, other, core } = fixture(t);
  create(store, "gates");
  const first = drive(store, core, "gates");
  assert.equal(first.pendingGate?.name, "Strategy", first.reason);
  const db = other();
  assert.deepEqual(drive(db, core, "gates").pendingGate, first.pendingGate);
  assert.equal(
    snapshot(db, "gates", undefined, false).detail?.pendingGate?.outputs,
    "Investigate or Implement",
  );
  const cmd = message(first, "Implement", "first");
  for (const mismatch of [
    { attempt: 2 },
    { name: "Case" },
    { stage: "scope" },
    { parent: "diagnose" },
    { revision: "wrong" },
    { evidenceDigest: "wrong" },
  ]) {
    assert.throws(
      () => answerGate(db, { ...cmd, gate: { ...cmd.gate, ...mismatch } }),
      /changed/,
    );
  }
  assert.throws(
    () => answerGate(db, { ...cmd, projectId: "another" }),
    /checkout/,
  );
  assert.throws(() => answerGate(db, { ...cmd, answer: " " }), /answer/);
  assert.throws(
    () => answerGate(db, { ...cmd, answer: "create 3 more iterations" }),
    /Choose/,
  );
  assert.deepEqual(load(db, "gates").pendingGate, first.pendingGate);
  assert.throws(
    () =>
      decide(
        db,
        "gates",
        { gateId: "bad", candidateDigest: "x", evidenceDigest: "y" },
        "accept",
        "",
      ),
    /current gate/,
  );
  const receipt = envelope(db, core, cmd);
  assert.ok(receipt.ok, JSON.stringify(receipt));
  const third = drive(db, core, "gates");
  assert.equal(third.pendingGate?.name, "Case", third.reason);
  assert.ok(third.answers?.[1]?.reason);
  assert.equal(third.answers?.[1]?.answer, undefined);
  assert.deepEqual(envelope(db, core, cmd), receipt);
  assert.equal(load(db, "gates").version, third.version);
  assert.throws(
    () => answerGate(db, { ...cmd, requestId: "other" }),
    /changed/,
  );
  assert.throws(
    () => answerGate(db, { ...cmd, answer: "changed" }),
    /already used/,
  );
  answerGate(db, message(third, "Retry without duplicating.", "second"));
  const final = drive(db, core, "gates");
  assert.equal(final.state, "await_owner", final.reason);
  assert.equal(final.routeLog?.find((e) => e.from === "plan")?.to, "implement");
  assert.ok(!final.visits?.some((v) => v.name === "diagnose"));
  assert.ok(final.check && final.review && final.gate);
  assert.equal(final.branch, undefined);
  assert.equal(final.reports?.length, 1);
  assert.equal(decide(db, "gates", final.gate, "accept", "").state, "accepted");
});
test("targets cannot manufacture patch authority or supply their own stage context", (t) => {
  const { store, core, base, revision } = fixture(t, false);
  const start = (name: string, target: unknown) =>
    create(store, name, demoTask, undefined, {
      target,
      base,
      revision,
      taskType: "Report",
    });
  for (const target of [
    { stage: "summarize" },
    { stage: "summarize", sourceRun: "missing" },
    { stage: "implement" },
    { worker: "reviewer" },
    { worker: "builder" },
    { stage: "review" },
    { stage: "trace" },
    { worker: "unknown" },
    { stage: "summarize", worker: "analyst" },
    { stage: "summarize", model: "override" },
  ])
    assert.throws(() => start("invalid", target));
  start("worker", { worker: "analyst" });
  const worker = drive(store, core, "worker");
  assert.equal(worker.state, "reported", worker.reason);
  assert.equal(worker.entry?.worker, "analyst");
  assert.ok(!worker.gate && !worker.candidate && !worker.scope);
  start("normal", { worker: "foreman" });
  const run = drive(store, core, "normal");
  assert.equal(run.state, "await_owner", run.reason);
  assert.throws(
    () => start("early", { stage: "summarize", sourceRun: "normal" }),
    /accepted/,
  );
  decide(store, "normal", run.gate!, "accept", "");
  const event = eventTriggers(store)[0]!;
  assert.equal(event.issue, undefined);
  assert.throws(() => eventAccess(store, event.id, "authorize", event.review));
  assert.throws(() =>
    eventAccess(store, event.id, "authorize", {
      review: event.review,
      sourceRun: "worker",
    }),
  );
  eventAccess(store, event.id, "authorize", {
    review: event.review,
    sourceRun: "normal",
  });
  const authorized = eventTriggers(store)[0]!;
  assert.equal(authorized.enabled, true);
  assert.equal(authorized.sourceRun, "normal");
  assert.notEqual(authorized.proof, authorized.review);
  const schedule = schedules(store)[0]!;
  assert.ok("review" in schedule);
  assert.throws(() =>
    configure(store, schedule.id, "authorize", schedule.review),
  );
  configure(store, schedule.id, "authorize", {
    review: schedule.review,
    sourceRun: "normal",
  });
  const saved = schedules(store)[0]!;
  assert.ok(saved.enabled && "target" in saved.spec);
  assert.deepEqual(saved.spec.target, {
    stage: "summarize",
    sourceRun: "normal",
  });
  const request = {
    runId: "stage",
    expectedVersion: 0,
    base,
    revision,
    generation: 1,
    taskType: "Report",
    task: demoTask,
    adapter: "demo",
    daily: null,
    target: { stage: "summarize", sourceRun: "normal" },
  };
  assert.throws(
    () => preflight(store, core, { ...request, runner: "override" }),
    /overrides/,
  );
  assert.equal(
    preflight(store, core, request).entry?.digest,
    run.gate!.evidenceDigest,
  );
  const r = start("stage", request.target);
  const job = prepare(store, r);
  const input = JSON.parse(
    readFileSync(join(job.directory, "input.json"), "utf8"),
  );
  assert.equal(input.context.stageName, "summarize");
  assert.equal(input.context.sourceRun.diff, run.candidate!.diff);
  assert.equal(input.context.files, undefined);
  core.launch(job);
  const report = drive(store, core, "stage");
  assert.equal(report.state, "reported", report.reason);
  assert.ok(!report.branch && !report.candidate && !report.gate);
  assert.match(report.summary!, /summarize/);
  assert.equal(load(store, "stage").cleaned, true);
  assert.ok(!existsSync(report.work));
});

test("Visual preserves the order of decisions and the protected final disposition", (t) => {
  const { store, revision } = fixture(t, false);
  const gates = ["Zulu", "Alpha"].map((name) => ({
    name,
    prompt: "Question?",
    outputs: "A response",
  }));
  const input = {
    source: revision,
    token: null,
    edits: [],
    skills: [],
    changes: {},
  };
  const result = visualFactory(store, {
    ...input,
    workflow: { kind: "gates", stage: "review", gates },
  });
  assert.ok(result.form, result.diagnostic?.message);
  assert.deepEqual(result.form.stages.at(-1)?.gateOrder, ["Zulu", "Alpha"]);
  assert.match(
    result.edits!.find((e) => e.path === "factory.yaml")!.content!,
    /Zulu:[\s\S]+Alpha:[\s\S]+disposition:/,
  );
  assert.throws(() =>
    visualFactory(store, {
      ...input,
      workflow: { kind: "gates", stage: "plan", gates: [gates[0], gates[0]] },
    }),
  );
});

test("child decisions stay local and a review question cannot replace disposition", (t) => {
  const { store, core, factory, config } = fixture(t, false, false);
  const yaml = readFileSync(config, "utf8")
    .replace(
      "prompt: Trace the retry.",
      `prompt: Trace the retry.
          gates:
            detail: {when: Always, prompt: Check the trace., outputs: Feedback}`,
    )
    .replace(
      "        disposition:",
      `        notes: {prompt: Describe residual risks., outputs: A short note}
        disposition:`,
    );
  writeFileSync(config, yaml);
  importFactory(store, resolveFactory(factory), true);
  create(store, "scoped");
  const child = drive(store, core, "scoped");
  assert.equal(child.state, "await_gate", child.reason);
  assert.equal(child.pendingGate?.parent, "diagnose");
  assert.match(
    snapshot(store, "scoped", undefined, false).detail!.gateEvidence!,
    /trace/,
  );
  answerGate(store, message(child, "private trace detail", "detail"));
  const launch = core.launch;
  const observations: Record<string, string> = {};
  core.launch = (job) => {
    const input = JSON.parse(
      readFileSync(join(job.directory, "input.json"), "utf8"),
    );
    observations[input.context.stageName ?? job.stage] = JSON.stringify(
      input.context.gateAnswers ?? [],
    );
    return launch(job);
  };
  const reviewed = drive(store, core, "scoped");
  assert.equal(reviewed.pendingGate?.name, "notes", reviewed.reason);
  assert.match(observations.isolate!, /private trace detail/);
  assert.doesNotMatch(observations.build!, /private trace detail/);
  assert.ok(reviewed.review && reviewed.check && !reviewed.gate);
  const note = message(reviewed, "accept", "note");
  answerGate(store, note);
  const owner = load(store, "scoped");
  assert.equal(owner.state, "await_owner");
  assert.ok(!owner.branch && owner.gate);
  assert.equal(
    snapshot(store, "scoped", undefined, false).detail!.quality.gates.length,
    1,
  );
  decide(store, "scoped", owner.gate, "rework", "Check reconnect.");
  const next = drive(store, core, "scoped");
  assert.equal(next.attempt, 2);
  assert.notEqual(next.pendingGate?.gateId, reviewed.pendingGate?.gateId);
  assert.throws(
    () => answerGate(store, { ...note, requestId: "again" }),
    /changed/,
  );
  assert.doesNotMatch(observations.build!, /accept/);
});
test("gate references must name a prior question and disposition must stay last", (t) => {
  const { config, factory } = fixture(t);
  const yaml = readFileSync(config, "utf8");
  for (const text of [
    yaml.replace('Gate "Strategy"', 'Gate "Unknown"'),
    yaml.replace("Never for this fix", 'Gate "Case" = "yes"'),
    yaml.replace(
      "Choose accept, rework with feedback, or discard.",
      "Choose accept, rework with feedback, or discard.\n        later: {prompt: More, outputs: Input}",
    ),
    yaml.replace("Strategy: {", "disposition: {"),
  ]) {
    writeFileSync(config, text);
    assert.throws(() => resolveFactory(factory), /gate|disposition/);
  }
});

test("owner revisions keep the latest screenshot and feedback through draft and rework", (t) => {
  const { store, core, config, factory } = fixture(t, true, false);
  const yaml = readFileSync(config, "utf8")
    .replace(/        Migration:[^\n]+\n        Case:[^\n]+\n/, "")
    .replace("stage: diagnose", "stage: plan")
    .replace(
      'Gate "Strategy" = "Investigate"',
      'Gate "Strategy" = "Revise preview"',
    )
    .replace('Gate "Strategy" = "Implement"', 'Gate "Strategy" = "Draft"');
  writeFileSync(config, yaml);
  importFactory(store, resolveFactory(factory), true);
  create(store, "preview");
  let reviewImages: string[] = [];
  let buildSummary: string | undefined;
  const worker = {
    ...core,
    launch(job: Parameters<typeof core.launch>[0]) {
      const id = core.launch(job);
      if (job.stage === "review") {
        const input = JSON.parse(
          readFileSync(join(job.directory, "input.json"), "utf8"),
        );
        reviewImages = input.images;
        buildSummary = input.context.build;
      }
      if (job.stage === "analysis" || job.stage === "build") {
        const path = join(job.directory, "result.json");
        const result = JSON.parse(readFileSync(path, "utf8"));
        result.payload.artifacts = [screenshot(job.directory)];
        writeFileSync(path, JSON.stringify(result));
      }
      return id;
    },
  };
  for (let round = 0; round <= 4; round++) {
    const run = drive(store, worker, "preview");
    assert.equal(run.state, "await_gate", run.reason);
    assert.deepEqual(run.pendingGate?.choices, ["Revise preview", "Draft"]);
    const shown = snapshot(store, "preview", undefined, false).detail!
      .artifacts;
    assert.equal(shown.length, round + 1);
    assert.deepEqual(
      shown.filter((x) => x.asked),
      [shown.at(-1)],
    );
    const cmd = message(
      run,
      round < 4 ? "Revise preview" : "Draft",
      "round-" + round,
    );
    assert.throws(
      () => answerGate(store, { ...cmd, feedback: "x".repeat(8193) }),
      /Feedback/,
    );
    const answer = {
      ...cmd,
      feedback: round < 4 ? "Show three more" : "Use the last one",
    };
    answerGate(store, answer);
    assert.throws(
      () => answerGate(store, { ...answer, feedback: "changed" }),
      /already used/,
    );
  }
  const draft = load(store, "preview");
  assert.equal(draft.stage, "build");
  const job = prepare(store, draft);
  const input = JSON.parse(
    readFileSync(join(job.directory, "input.json"), "utf8"),
  );
  assert.deepEqual(input.context.gateAnswers.at(-1), {
    stage: "plan",
    name: "Strategy",
    answer: "Draft",
    feedback: "Use the last one",
  });
  assert.equal(input.images.length, 1);
  assert.equal(input.context.stageReports.at(-1).artifacts[0].attachment, 1);
  assert.ok(input.context.stageReports[0].artifacts[0].omitted);
  worker.launch(job);
  consume(store, draft, job);
  const reviewed = drive(store, worker, "preview");
  assert.equal(reviewed.state, "await_owner", reviewed.reason);
  assert.equal(buildSummary, reviewed.summary);
  assert.deepEqual(reviewImages, [
    input.images[0],
    reviewed.evidence["build:0"],
  ]);
  verifyEvidence(store, reviewed);
  const rework = decide(
    store,
    "preview",
    reviewed.gate!,
    "rework",
    "Adjust the copy",
  );
  assert.equal(rework.evidence[reviewed.artifacts![0]!.id], input.images[0]);
});
