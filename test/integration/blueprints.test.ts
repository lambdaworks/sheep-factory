import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { join } from "node:path";
import { branchFixture } from "../support/blueprint.ts";
import { readFileSync, writeFileSync } from "node:fs";
import { workspace } from "../support/checkout.ts";
import { localCore } from "../support/core.ts";
import { seed, demoTask } from "../../src/delivery/demo.ts";
import { visualFactory } from "../../src/factory/visual.ts";
import { checkFile } from "../../mod/check.js";
import { snapshot } from "../../src/panel/snapshot.ts";
import { resolveFactory } from "../../src/factory/resolve.ts";
import { importFactory } from "../../src/factory/revisions.ts";
import { create, drive, decide } from "../../src/delivery/engine.ts";
import { load, verifyEvidence } from "../../src/delivery/records.ts";
import { prepare, consume } from "../../src/delivery/stages.ts";

function fixture(t: TestContext) {
  const { root, open } = workspace(t);
  const project = join(root, "project");
  seed(project, { factory: true });
  const { factory, config, yaml } = branchFixture(project);
  return { store: open(project), factory, config, yaml };
}
test("ordered branches, inline continuity, scoped results and recovery", (t) => {
  const { store, factory } = fixture(t);
  const resolved = resolveFactory(factory);
  importFactory(store, resolved, true);
  const { core } = localCore();
  const run = create(store, "branch", demoTask);
  function step() {
    const r = load(store, run.runId);
    const job = prepare(store, r);
    const input = JSON.parse(
      readFileSync(join(job.directory, "input.json"), "utf8"),
    );
    core.launch(job);
    consume(store, r, job);
    return input;
  }
  step();
  step();
  step();
  const saved = load(store, run.runId);
  assert.equal(saved.routeLog?.find((e) => e.from === "plan")?.to, "diagnose");
  assert.equal(
    saved.routeLog?.find((e) => e.from === "plan")?.matches?.filter(Boolean)
      .length,
    2,
  );
  assert.equal(saved.job, undefined);
  const trace = step(),
    isolate = step();
  assert.equal(trace.context.stageName, "trace");
  assert.equal(isolate.context.stageName, "isolate");
  assert.equal(trace.context.stageReports, undefined);
  assert.deepEqual(
    trace.context.handoff.map((report: { name: string }) => report.name),
    ["plan"],
  );
  assert.equal(
    trace.context.enclosingScope.inputs,
    "Scoped files and retry case.",
  );
  step();
  const build = step();
  assert.deepEqual(
    build.context.stageReports.map((r: { name: string }) => r.name),
    ["plan", "diagnose"],
  );
  const gated = drive(store, core, run.runId);
  assert.equal(gated.state, "await_owner", gated.reason);
  const sessions = gated.visits!;
  const session = (name: string) =>
    sessions.find((v) => v.name === name)!.session;
  assert.ok(session("scope"));
  assert.equal(session("scope"), session("plan"));
  assert.equal(session("trace"), session("isolate"));
  assert.notEqual(session("trace"), session("scope"));
  assert.equal(sessions.filter((v) => v.name === "plan").length, 1);
  assert.ok(!sessions.some((v) => v.name === "summarize"));
  assert.match(
    gated.reports!.find((r) => r.name === "isolate")!.summary,
    /Continued after trace/,
  );
  assert.notEqual(session("review"), session("implement"));
  const detail = snapshot(store, run.runId, run.revision, false).detail!;
  assert.deepEqual(
    detail.reports!.map((r) => r.name),
    ["plan", "diagnose"],
  );
  assert.equal(
    detail.visits!.find((v) => v.name === "trace")!.session,
    session("isolate"),
  );
  assert.equal(
    detail.visits!.find((v) => v.name === "trace")!.summary,
    undefined,
  );
  assert.ok(detail.visits!.find((v) => v.name === "diagnose")!.summary);
  verifyEvidence(store, gated);
  decide(store, run.runId, gated.gate!, "rework", "Also test offline replay");
  const again = drive(store, core, run.runId);
  assert.equal(again.state, "await_owner", again.reason);
  assert.equal(again.visits!.filter((v) => v.name === "plan").length, 1);
  assert.notEqual(
    again.visits!.filter((v) => v.name === "implement").at(-1)!.session,
    session("implement"),
  );
  verifyEvidence(store, again);
});
test("reject invalid scope boundaries and routes around independent review", (t) => {
  const { config, factory, yaml } = fixture(t);
  for (const [from, to] of [
    ["stage: diagnose", "stage: trace"],
    [
      "worker: analyst\n          prompt: Trace",
      "worker: foreman\n          prompt: Trace",
    ],
    ["to: end\n      to: implement", "to: trace\n      to: implement"],
    ["stage: diagnose", "stage: review"],
    ["stage: diagnose", "stage: end"],
  ] as const) {
    writeFileSync(config, yaml.replace(from, to));
    assert.throws(() => resolveFactory(factory), to);
  }
});
test("Visual and Source share ordered routes, nested fields and off-path stages", (t) => {
  const { store, factory, yaml } = fixture(t);
  const { revision } = importFactory(store, resolveFactory(factory), true);
  const input = {
    source: revision,
    token: null,
    edits: [],
    skills: [],
    changes: {},
  };
  const { form } = visualFactory(store, input);
  assert.ok(form?.branched);
  const index = form.stages.findIndex((s) => s.name === "trace");
  assert.equal(form.stages[index]?.parent, "diagnose");
  assert.equal(form.stages.find((s) => s.name === "summarize")?.offPath, true);
  const edges = form.stages.find((s) => s.name === "plan")!.to;
  assert.ok(Array.isArray(edges));
  const changed = visualFactory(store, {
    ...input,
    changes: {
      [index + ".prompt"]: "Follow the request ID.",
      [index + ".inputs"]: "Retry trace.",
    },
    workflow: { kind: "routes", stage: "plan", to: [...edges].reverse() },
  });
  assert.ok(changed.form, changed.diagnostic?.message);
  const text = changed.edits!.find((e) => e.path === "factory.yaml")!.content!;
  assert.ok(text.indexOf("stage: implement") < text.indexOf("stage: diagnose"));
  assert.match(
    text,
    /trace:\s+worker: analyst\s+prompt: Follow the request ID\.\s+to: isolate\s+inputs: Retry trace\./,
  );
  assert.deepEqual(checkFile("factory.yaml", text), []);
  assert.equal(
    changed.form.stages.find((s) => s.name === "summarize")?.offPath,
    true,
  );
  const broken = yaml
    .replace("stage: diagnose", "stage: missing")
    .replace(
      "worker: analyst\n          prompt: Trace",
      "worker: foreman\n          prompt: Trace",
    )
    .replace("to: end\n      to: implement", "to: trace\n      to: implement");
  const issues = checkFile("factory.yaml", broken);
  assert.equal(issues.length, 3, JSON.stringify(issues));
  assert.match(broken.split("\n")[issues[0]!.line - 1]!, /missing/);
  assert.match(issues[1]!.message, /cycle/);
  assert.match(issues[2]!.message, /finish/);
});
for (const loop of [false, true])
  test(
    loop
      ? "a valid loop with an exit stops at the repetition limit"
      : "no route matches and resume cannot replay a completed worker",
    (t) => {
      const { store, config, factory, yaml } = fixture(t);
      writeFileSync(
        config,
        loop
          ? yaml.replace("stage: diagnose", "stage: plan")
          : yaml.replaceAll("when: ", "when: Never "),
      );
      importFactory(store, resolveFactory(factory), true);
      const { core, terminals } = localCore();
      create(store, "pause");
      const paused = drive(store, core, "pause");
      assert.equal(paused.state, "inspection", paused.reason);
      assert.match(paused.reason!, loop ? /limit/ : /No condition/);
      assert.equal(paused.gate, undefined);
      assert.equal(paused.candidate, undefined);
      const count = terminals.size;
      assert.throws(() => drive(store, core, "pause"), /No safe route/);
      assert.equal(terminals.size, count);
      assert.equal(
        paused.visits?.filter((v) => v.name === "plan").length,
        loop ? 4 : 1,
      );
    },
  );
test("a resumed inline turn must confirm its actual session", (t) => {
  const { store, factory } = fixture(t);
  importFactory(store, resolveFactory(factory), true);
  const { core } = localCore();
  const launch = core.launch;
  core.launch = (job) => {
    const address = launch(job);
    if (job.stage === "analysis") {
      const path = join(job.directory, "result.json");
      writeFileSync(
        path,
        JSON.stringify({
          ...JSON.parse(readFileSync(path, "utf8")),
          session: "00000000-1234-5678-1234-123456789abc",
        }),
      );
    }
    return address;
  };
  create(store, "mismatch");
  const stopped = drive(store, core, "mismatch");
  assert.equal(stopped.state, "failed");
  assert.match(stopped.reason!, /session identity/);
  assert.equal(stopped.gate, undefined);
  assert.equal(stopped.visits!.length, 1);
});

test("ordered entry, skipped child and post-check routes continue in the Foreman session", (t) => {
  const { store, config, factory, yaml } = fixture(t);
  writeFileSync(
    config,
    yaml
      .replace(
        "start: { to: scope }",
        "start: { to: [{stage: scope, when: Begin the task.}] }",
      )
      .replace("when: A retry", "when: Never a retry")
      .replace(
        "to: review",
        `to:
        - stage: summarize
          when: Evidence is available.
        - stage: review
          when: Otherwise.`,
      )
      .replace(
        "Summarize the run.\n      to: end",
        "Summarize the run.\n      to: review",
      ),
  );
  importFactory(store, resolveFactory(factory), true);
  const { core } = localCore();
  const calls: string[] = [];
  const launch = core.launch;
  core.launch = (job) => {
    assert.ok(job.stage);
    calls.push(job.stage);
    if (job.stage === "route" && calls.includes("check")) {
      const { context } = JSON.parse(
        readFileSync(join(job.directory, "input.json"), "utf8"),
      );
      assert.equal(context.check.exit, 0);
      assert.ok(context.diff);
    }
    return launch(job);
  };
  create(store, "alternate");
  const first = drive(store, core, "alternate");
  assert.equal(first.state, "await_owner", first.reason);
  assert.deepEqual(
    first.routeLog?.filter((e) => e.matches).map((e) => [e.from, e.to]),
    [
      ["start", "scope"],
      ["plan", "implement"],
      ["implement", "summarize"],
    ],
  );
  assert.deepEqual(calls, [
    "route",
    "scope",
    "analysis",
    "route",
    "build",
    "regression",
    "check",
    "route",
    "analysis",
    "review",
  ]);
  assert.ok(!first.visits!.some((v) => v.name === "diagnose"));
  assert.equal(
    first.reports!.find((v) => v.name === "summarize")!.beforeBuild,
    false,
  );
  const prior = first.visits!.find((v) => v.name === "scope")!.session;
  decide(store, "alternate", first.gate!, "rework", "Exercise a second replay");
  const again = drive(store, core, "alternate");
  assert.equal(again.state, "await_owner", again.reason);
  assert.equal(again.reports?.filter((v) => v.name === "summarize").length, 1);
  assert.ok(
    again
      .visits!.filter((v) => v.worker === "foreman")
      .every((v) => v.session === prior),
  );
  assert.equal(again.visits!.filter((v) => v.name === "scope").length, 1);
  verifyEvidence(store, again);
});
