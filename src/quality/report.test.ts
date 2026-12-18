import { test } from "node:test";
import assert from "node:assert/strict";
import { summarize, type Case } from "./report.ts";
import { resolveFactory } from "../factory/resolve.ts";
import { classify, sampled, judge } from "./score.ts";

function pair(i: number): Case {
  const good = [0, 1, 3, 6].includes(i);
  return {
    runId: "run" + i,
    started: "2026-12-16T00:00:00.000Z",
    revision: "rev",
    taskType: "Fix",
    cohort: "production",
    evaluator: "checks-v1",
    state: good ? "accepted" : "discarded",
    attempts: 1,
    costs: [null],
    gates: [
      {
        gateId: "g" + i,
        digest: "d" + i,
        attempt: 1,
        action: good ? "accept" : "discard",
        reasonKind: "defect",
        reason: "test",
        reviewMs: 1000 * i,
        shadow: {
          status: i === 6 ? "late" : "scored",
          recommend: i < 3 || i === 6,
        },
      },
    ],
    corrections: [],
  };
}

test("QA-3 uses the same six eligible pairs and excludes the late seventh", () => {
  const rows = Array.from({ length: 7 }, (_, i) => pair(i));
  const { metrics, gaps } = summarize(rows);
  const counts = Object.fromEntries(
    Object.entries(metrics).map(([k, v]) => [
      k,
      [v.numerator.length, v.denominator.length],
    ]),
  );
  assert.deepEqual(counts, {
    firstPass: [4, 7],
    coverage: [6, 7],
    precision: [2, 3],
    falsePositives: [1, 3],
    goodHeld: [1, 3],
    agreement: [4, 6],
  });
  assert.deepEqual(gaps.late, ["run6"]);
  assert.deepEqual(metrics.falsePositives.numerator, ["run2"]);
});
test("empty cohorts, missing costs, scope changes, retries and cancellations are explicit", () => {
  assert.equal(summarize([]).metrics.precision.value, null);
  const r = pair(0);
  r.gates[0]!.attempt = 2;
  r.attempts = 2;
  r.costs = [2, null];
  const s = pair(2);
  s.gates[0]!.reasonKind = "scope";
  const c = pair(3);
  c.gates = [];
  c.state = "canceled";
  const result = summarize([r, s, c]);
  assert.equal(result.metrics.firstPass.value, 0);
  assert.equal(result.metrics.coverage.value, 0.5);
  assert.deepEqual(result.gaps.unknown, ["run2"]);
  assert.deepEqual(result.gaps.canceled, ["run3"]);
  assert.equal(result.cost.complete, false);
  assert.equal(result.cost.perAccepted, 2);
  assert.equal(result.medianReviewMs, 1000);
});
test("sampling is stable at percentage boundaries and the shadow rubric uses only frozen facts", () => {
  assert.equal(sampled("task", "v1", 0), false);
  assert.equal(sampled("task", "v1", 100), true);
  assert.equal(sampled("task", "v1", 47), sampled("task", "v1", 47));
  const inputs = { reproduced: true, passed: true, blocking: 0, notes: 1 };
  assert.equal(judge(inputs, 9).recommend, true);
  assert.equal(judge(inputs, 9.1).recommend, false);
});

test("no base comparison does not penalize a passing suite or invent test coverage", () => {
  const inputs = { reproduced: null, passed: true, blocking: 0, notes: 0 };
  assert.equal(judge(inputs, 9).value, 10);
  assert.equal(judge({ ...inputs, passed: null }, 9).recommend, false);
  assert.equal(judge({ ...inputs, passed: false }, 9).recommend, false);
});
test("invalid task labels, a prior failed build and missing judgments do not earn credit", () => {
  const scorer = resolveFactory("examples/reminders").manifest.scorer!;
  assert.equal(
    classify(scorer, { label: "invented", rationale: "unknown" }).status,
    "invalid-label",
  );
  const r = pair(0);
  r.priorBuilds = 1;
  r.gates[0]!.shadow = { status: "unsampled" };
  const t = pair(1);
  t.gates[0]!.shadow = { status: "timeout" };
  const report = summarize([r, t]);
  assert.deepEqual(report.metrics.firstPass.numerator, ["run1"]);
  assert.equal(report.metrics.coverage.value, 0);
  assert.deepEqual(report.gaps.unsampled, ["run0"]);
  assert.deepEqual(report.gaps.timeout, ["run1"]);
});
