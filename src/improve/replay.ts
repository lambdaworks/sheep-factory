import { requireState } from "../delivery/git.ts";
import { canonical } from "../factory/profile.ts";
import { hash } from "../digest.ts";

export type Observation = {
  id: string;
  runId: string;
  bug: string;
  issue?: string;
  gateId: string;
  digest: string;
  evidence: string;
  taskType: string;
  evaluator: string;
  revision: string;
  reason: string;
  outcome: "good" | "defect" | "unknown";
  value: number | null;
};
export const digestOf = (value: unknown) => hash(canonical(value));
export const normalize = (text: string) =>
  text
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();

export type Protocol = {
  metric: "falsePositives";
  minPairs: number;
  observationWindow?: number;
  minReduction: number;
  maxExtraHolds: number;
  maxCheckRegressions: 0;
  repetitions: 1;
  costCeilingUsd: number;
  timeoutMs: number;
};
export const illustration: Protocol = {
  metric: "falsePositives",
  minPairs: 20,
  minReduction: 2,
  maxExtraHolds: 0,
  maxCheckRegressions: 0,
  repetitions: 1,
  costCeilingUsd: 0,
  timeoutMs: 5000,
};
export function protocol(input: unknown): Protocol | null {
  if (input === null) return null;
  const p = input as Protocol;
  requireState(
    p &&
      canonical(
        Object.keys(p)
          .filter((k) => k !== "observationWindow")
          .sort(),
      ) === canonical(Object.keys(illustration).sort()) &&
      (p.observationWindow === undefined ||
        (Number.isSafeInteger(p.observationWindow) &&
          p.observationWindow >= p.minPairs)) &&
      p.metric === "falsePositives" &&
      p.maxCheckRegressions === 0 &&
      p.repetitions === 1 &&
      [p.minPairs, p.minReduction, p.timeoutMs].every(
        (n) => Number.isSafeInteger(n) && n > 0,
      ) &&
      Number.isSafeInteger(p.maxExtraHolds) &&
      p.maxExtraHolds >= 0 &&
      Number.isFinite(p.costCeilingUsd) &&
      p.costCeilingUsd >= 0,
    "Provide a complete threshold protocol with positive pair, reduction and timeout limits, one replay, zero check regressions and a follow-up window at least as large as minPairs.",
  );
  return p;
}
export function eligible(row: Observation) {
  return (
    row.outcome !== "unknown" &&
    row.value !== null &&
    Number.isFinite(row.value) &&
    row.value >= 0 &&
    row.value <= 10
  );
}

// Inputs are newest first. The cohort includes all eligible first candidates, including holds.
export function patterns(rows: Observation[], threshold: number) {
  const groups = new Map<string, Observation[]>();
  const seen = new Set<string>();
  for (const row of rows) {
    if (seen.has(row.id)) continue;
    seen.add(row.id);
    const key = canonical([row.taskType, row.revision, row.evaluator]);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(row);
  }
  return [...groups.values()].flatMap((group) => {
    const window: Observation[] = [];
    const missing: string[] = [],
      unscored: string[] = [];
    for (const row of group) {
      if (window.length === 100) break;
      if (row.outcome === "unknown") missing.push(row.id);
      else if (!eligible(row)) unscored.push(row.id);
      else window.push(row);
    }
    const failures = window.filter((r) => r.outcome === "defect");
    const reasons = [
      ...new Set(failures.map((r) => normalize(r.reason)).filter(Boolean)),
    ];
    return reasons.flatMap((reason) => {
      const affected = failures.filter((r) => normalize(r.reason) === reason);
      const falsePositives = affected
        .filter((r) => r.value! >= threshold)
        .map((r) => r.id);
      if (affected.length < 10 && !falsePositives.length) return [];
      const { taskType, revision, evaluator } = affected[0]!;
      return [
        {
          taskType,
          revision,
          evaluator,
          reason,
          automatic: affected.length >= 10,
          population: window.length,
          affectedFraction: affected.length / window.length,
          support: affected.map((r) => r.id),
          falsePositives,
          counterexamples: window
            .filter((r) => r.outcome === "good" && r.value! >= threshold)
            .map((r) => r.id),
          missing,
          unscored,
          discovery: window,
        },
      ];
    });
  });
}

type Identity = Pick<Observation, "id" | "bug" | "issue">;
export function freezePairs(discovery: Identity[], holdout: Observation[]) {
  const ids = new Set(discovery.map((r) => r.id)),
    bugs = new Set(discovery.map((r) => r.bug)),
    issues = new Set(discovery.map((r) => r.issue).filter(Boolean));
  const pairs: Observation[] = [],
    excluded: { id: string; reason: string }[] = [];
  for (const r of holdout) {
    const reason = ids.has(r.id)
      ? "Repeated task"
      : bugs.has(r.bug) || (r.issue && issues.has(r.issue))
        ? "Related bug"
        : r.outcome === "unknown"
          ? "Unknown label"
          : !eligible(r)
            ? "Missing or invalid score"
            : null;
    if (reason) {
      excluded.push({ id: r.id, reason });
      continue;
    }
    ids.add(r.id);
    bugs.add(r.bug);
    if (r.issue) issues.add(r.issue);
    pairs.push(r);
  }
  return { pairs, excluded };
}

export function compare(
  pairs: Observation[],
  base: number,
  target: number,
  rules: Protocol | null,
  audit: {
    checkRegressions?: string[];
    elapsedMs?: number;
    started?: number;
  } = {},
) {
  protocol(rules);
  requireState(
    Number.isFinite(base) && base >= 0 && target > base && target <= 10,
    "Choose a higher threshold up to 10.",
  );
  requireState(
    !freezePairs([], pairs).excluded.length,
    "Each pair needs one unique task, bug, label and score.",
  );
  const decisions = pairs.map((r) => ({
    ...r,
    before: r.value! >= base,
    after: r.value! >= target,
  }));
  function totals(arm: "before" | "after") {
    const recommended = decisions.filter((r) => r[arm]);
    const falsePositives = recommended.filter(
      (r) => r.outcome === "defect",
    ).length;
    return {
      threshold: arm === "before" ? base : target,
      recommendations: recommended.length,
      falsePositives,
      goodHeld: decisions.filter((r) => !r[arm] && r.outcome === "good").length,
      precision: recommended.length
        ? (recommended.length - falsePositives) / recommended.length
        : null,
    };
  }
  const baseline = totals("before"),
    candidate = totals("after");
  const changed = decisions.filter((r) => r.before !== r.after);
  const regressions = changed
    .filter((r) => r.outcome === "good")
    .map((r) => r.id);
  const checkRegressions = audit.checkRegressions ?? [];
  const reduction = baseline.falsePositives - candidate.falsePositives;
  const elapsedMs =
    audit.started === undefined
      ? (audit.elapsedMs ?? 0)
      : Math.ceil(performance.now() - audit.started);
  const reasons: string[] = [];
  let status = "exploratory";
  if (!rules)
    reasons.push("No project protocol was selected before evaluation.");
  else {
    const small = pairs.length < rules.minPairs;
    const timeout = elapsedMs > rules.timeoutMs;
    const blocked =
      checkRegressions.length > 0 || regressions.length > rules.maxExtraHolds;
    if (small)
      reasons.push(`Need ${rules.minPairs} pairs. Found ${pairs.length}.`);
    if (timeout) reasons.push("Replay exceeded its time budget.");
    if (checkRegressions.length)
      reasons.push("A confirmed check regression blocks this comparison.");
    if (regressions.length > rules.maxExtraHolds)
      reasons.push("Too many additional good changes held.");
    if (reduction < rules.minReduction)
      reasons.push(
        `Need ${rules.minReduction} fewer false positives. Found ${reduction}.`,
      );
    status = blocked
      ? "blocked"
      : small || timeout
        ? "inconclusive"
        : reduction < rules.minReduction
          ? "target-missed"
          : "eligible";
  }
  return {
    status,
    reasons,
    baseline,
    candidate,
    reduction,
    pairs: pairs.length,
    changed: changed.map((r) => r.id),
    regressions,
    checkRegressions,
    decisions,
    costUsd: 0,
    elapsedMs,
  };
}

// Both examples have the same nine scores. Swap which tasks fall below the higher threshold.
export function examples() {
  return [0, 2].map((offset) =>
    compare(
      Array.from({ length: 9 }, (_, i): Observation => {
        const id = "case-" + (i + 1);
        return {
          id,
          runId: id,
          bug: id,
          digest: id,
          gateId: id,
          evidence: id,
          taskType: "Example",
          revision: "fixture",
          evaluator: "synthetic",
          reason: "",
          value: i === offset || i === offset + 1 ? 9 : 9.5,
          outcome: i < 2 ? "defect" : "good",
        };
      }),
      8.8,
      9.1,
      illustration,
    ),
  ) as [ReturnType<typeof compare>, ReturnType<typeof compare>];
}
