import type { Store } from "../storage/store.ts";
import { quality } from "../quality/report.ts";
import type { Protocol } from "../improve/replay.ts";
import type { Limits } from "../benchmark/suite.ts";

export type Policy = {
  taskType: string;
  evaluator: string;
  rules: Protocol | NonNullable<Limits["protocol"]>;
  threshold?: { base: number; target: number };
};
type Outcome = {
  id: string;
  runId: string;
  good: boolean;
  checkFailed: boolean;
  score: number | null;
};

export function sample(
  store: Store,
  revision: string,
  generation: number,
  policy: Policy,
  prior = false,
) {
  const rows = quality(store, {
    cohort: "production",
    revision,
    taskType: policy.taskType,
    evaluator: policy.evaluator,
  }).cases;
  const results: Outcome[] = [];
  const seen = new Set<string>();
  for (const row of rows) {
    const gate = row.gates[0],
      id = row.logicalTask ?? row.runId;
    if (
      row.factoryGeneration !== generation ||
      !gate?.action ||
      !gate.outcome ||
      gate.outcome === "unknown" ||
      seen.has(id) ||
      gate.checkPassed === undefined
    )
      continue;
    const s = gate.shadow;
    const score =
      s?.status === "scored" &&
      s.version === policy.evaluator &&
      s.scale === 10 &&
      typeof s.value === "number" &&
      s.value >= 0 &&
      s.value <= 10
        ? s.value
        : null;
    if (
      policy.threshold &&
      (score === null ||
        s?.recommend !==
          score >= (prior ? policy.threshold.base : policy.threshold.target) ||
        s?.threshold !==
          (prior ? policy.threshold.base : policy.threshold.target))
    )
      continue;
    seen.add(id);
    results.push({
      id,
      runId: row.runId,
      good: gate.outcome === "good",
      checkFailed: !gate.checkPassed,
      score,
    });
    if (
      results.length >=
      (policy.rules.observationWindow ?? policy.rules.minPairs)
    )
      break;
  }
  return results;
}

function totals(rows: Outcome[], threshold?: number) {
  return {
    cases: rows.map((r) => r.id),
    count: rows.length,
    accepted: rows.filter((r) => r.good).length,
    failedChecks: rows.filter((r) => r.checkFailed).map((r) => r.id),
    falsePositives:
      threshold === undefined
        ? null
        : rows
            .filter((r) => !r.good && r.score !== null && r.score >= threshold)
            .map((r) => r.id),
    goodHeld:
      threshold === undefined
        ? null
        : rows
            .filter((r) => r.good && r.score !== null && r.score < threshold)
            .map((r) => r.id),
  };
}
export function observe(
  store: Store,
  event: {
    policy: Policy;
    prior: Outcome[];
    revision: string;
    generation: number;
  },
) {
  const { policy, prior } = event,
    { rules, threshold } = policy;
  const rows = sample(store, event.revision, event.generation, policy);
  const before = totals(prior, threshold?.base),
    after = totals(rows, threshold?.target);
  const losses = rows
    .filter((r) =>
      threshold
        ? r.good && r.score! >= threshold.base && r.score! < threshold.target
        : !r.good,
    )
    .map((r) => r.id);
  const limit =
    rules.metric === "acceptance" ? rules.maxLosses : rules.maxExtraHolds;
  const alerts = [];
  if (losses.length > limit)
    alerts.push({
      reason: threshold
        ? "Additional good changes held"
        : "Owner-confirmed defects",
      cases: losses,
      limit,
    });
  if (after.failedChecks.length > rules.maxCheckRegressions)
    alerts.push({
      reason: "Failed checks",
      cases: after.failedChecks,
      limit: rules.maxCheckRegressions,
    });
  const pending = rows.length < rules.minPairs;
  return {
    before,
    after,
    minimum: rules.minPairs,
    window: rules.observationWindow ?? rules.minPairs,
    status: pending
      ? "pending"
      : alerts.length
        ? "regression"
        : "within-limits",
    alerts: pending ? [] : alerts,
  };
}
