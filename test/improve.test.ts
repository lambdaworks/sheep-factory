import { test } from "node:test";
import assert from "node:assert/strict";
import {
  examples,
  illustration,
  freezePairs,
  compare,
  patterns,
  protocol,
  type Observation,
} from "../src/improve/replay.ts";

function observation(i: number): Observation {
  return {
    id: "task" + i,
    runId: "run" + i,
    bug: "bug" + i,
    gateId: "gate" + i,
    digest: "digest" + i,
    evidence: "proof" + i,
    taskType: "Bug fix",
    evaluator: "checks-v1",
    revision: "rev",
    reason: "  Retry    failed! ",
    outcome: "defect",
    value: 9,
  };
}
test("the two nine-case replays start with the same precision and yield opposite outcomes", () => {
  const [better, worse] = examples();
  for (const result of [better, worse]) {
    assert.equal(result.baseline.recommendations, 9);
    assert.equal(result.baseline.falsePositives, 2);
    assert.equal(result.candidate.recommendations, 7);
    assert.notEqual(result.status, "eligible");
    assert.ok(result.reasons.some((reason) => reason.includes("20")));
  }
  assert.equal(better.candidate.falsePositives, 0);
  assert.equal(better.candidate.goodHeld, 0);
  assert.equal(better.status, "inconclusive");
  assert.equal(worse.candidate.falsePositives, 2);
  assert.equal(worse.candidate.goodHeld, 2);
  assert.deepEqual(worse.regressions, ["case-3", "case-4"]);
  assert.deepEqual(better.changed, ["case-1", "case-2"]);
});
test("ten retries are one observation and the last hundred distinct tasks form the denominator", () => {
  const attempts = Array.from({ length: 10 }, (_, i) => ({
    ...observation(0),
    runId: "retry" + i,
  }));
  const one = patterns(attempts, 8.8)[0]!;
  assert.equal(one.support.length, 1);
  assert.equal(one.automatic, false);
  const rows = Array.from({ length: 110 }, (_, i) => observation(i));
  rows[1]!.reason = "retry failed";
  const pattern = patterns([...attempts, ...rows], 8.8)[0]!;
  assert.equal(pattern.automatic, true);
  assert.equal(pattern.population, 100);
  assert.equal(pattern.support.length, 100);
  assert.ok(!pattern.support.includes("task100"));
});
test("disjoint cases, known labels and on-time scores only", () => {
  const a = observation(1),
    b = observation(2);
  const { pairs, excluded } = freezePairs(
    [a],
    [
      a,
      { ...b, bug: a.bug },
      observation(3),
      observation(3),
      { ...observation(4), outcome: "unknown" },
      { ...observation(5), value: null },
    ],
  );
  assert.deepEqual(
    pairs.map((row) => row.id),
    ["task3"],
  );
  assert.equal(excluded.length, 5);
});
test("only an explicit protocol can qualify a bounded replay", () => {
  const rows = Array.from({ length: 20 }, (_, i) => observation(i));
  assert.equal(compare(rows, 8.8, 9.1, null).status, "exploratory");
  assert.equal(compare(rows, 8.8, 9.1, illustration).status, "eligible");
  assert.equal(
    compare(rows, 8.8, 9.1, illustration, { checkRegressions: ["task0"] })
      .status,
    "blocked",
  );
  assert.equal(
    compare(rows, 8.8, 9.1, illustration, { elapsedMs: 60000 }).status,
    "inconclusive",
  );
  assert.throws(() => protocol({ ...illustration, observationWindow: 1 }));
  assert.equal(
    protocol({ ...illustration, observationWindow: 40 })?.observationWindow,
    40,
  );
  assert.throws(() => protocol({ ...illustration, minPairs: 0 }));
  assert.throws(() => protocol({ ...illustration, metric: "accuracy" }));
  assert.throws(() => compare([...rows, rows[0]!], 8.8, 9.1, illustration));
});
