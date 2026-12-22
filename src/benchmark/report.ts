import { canonical } from "../factory/profile.ts";
import { provenance, type Plan, type Arm } from "./plan.ts";
import type { Trial } from "./trial.ts";

export function withinBudget(limits: Plan["limits"], trials: Trial[]) {
  const spent = trials.reduce((n, t) => n + t.costUsd, 0);
  return (
    trials.length < limits.maxTrials &&
    trials.every((t) => t.costUsd >= 0) &&
    (spent === 0 || spent < limits.costCeilingUsd)
  );
}

export function compare(
  plan: Plan,
  trials: Trial[],
  state: "running" | "canceled" | "complete" | "budget",
) {
  const bySlot = new Map(trials.map((t) => [t.ordinal, t]));
  const tasks = plan.tasks.map((task) => {
    const slots = plan.order.filter((s) => s.id === task.id);
    const missing: number[] = [];
    const scores: Record<Arm, Trial[]> = { baseline: [], candidate: [] };
    for (const slot of slots) {
      const t = bySlot.get(slot.ordinal);
      if (
        !t ||
        t.status !== "complete" ||
        t.commit !== task.commit ||
        t.inputDigest !== task.inputDigest ||
        t.arm !== slot.arm ||
        t.id !== slot.id ||
        t.repeat !== slot.repeat ||
        typeof t.checks !== "boolean" ||
        typeof t.acceptance !== "boolean" ||
        !Number.isFinite(t.costUsd) ||
        t.costUsd < 0 ||
        t.durationMs > plan.limits.timeoutMs ||
        (plan.configurations &&
          canonical(t.provenance) !==
            canonical(provenance(plan, plan.worker, slot)))
      ) {
        missing.push(slot.ordinal);
        continue;
      }
      scores[slot.arm].push(t);
    }
    const stable = (arm: Arm) => {
      const values = scores[arm],
        first = values[0];
      if (
        !first ||
        values.length !== plan.limits.repetitions ||
        values.some(
          (t) => t.acceptance !== first.acceptance || t.checks !== first.checks,
        )
      )
        return null;
      return { acceptance: first.acceptance!, checks: first.checks! };
    };
    const baseline = stable("baseline"),
      candidate = stable("candidate");
    const result = missing.length
      ? "incomplete"
      : !baseline || !candidate
        ? "mixed"
        : baseline.acceptance === candidate.acceptance
          ? "tie"
          : candidate.acceptance
            ? "win"
            : "loss";
    return {
      id: task.id,
      result,
      baseline,
      candidate,
      missing,
      checkRegression:
        scores.baseline.length === plan.limits.repetitions &&
        scores.candidate.length === plan.limits.repetitions &&
        scores.baseline.every((t) => t.checks) &&
        scores.candidate.every((t) => !t.checks),
    };
  });
  const count = (outcome: string) =>
    tasks.filter((t) => t.result === outcome).length;
  const wins = count("win"),
    losses = count("loss"),
    ties = count("tie"),
    pairs = wins + losses + ties;
  const rate = (arm: Arm) =>
    pairs
      ? tasks.filter((t) => t.baseline && t.candidate && t[arm]?.acceptance)
          .length / pairs
      : null;
  const gain = pairs ? (wins - losses) / pairs : null;
  const costUsd = trials.reduce((n, t) => n + t.costUsd, 0);
  const protocol = plan.limits.protocol;
  const checkRegressions = tasks
    .filter((t) => t.checkRegression)
    .map((t) => t.id);
  const verdict =
    state === "running" || state === "canceled"
      ? state
      : checkRegressions.length ||
          costUsd > plan.limits.costCeilingUsd ||
          (protocol && losses > protocol.maxLosses)
        ? "blocked"
        : state === "budget" ||
            pairs !== tasks.length ||
            trials.length !== plan.order.length ||
            (protocol && pairs < protocol.minPairs)
          ? "inconclusive"
          : !protocol
            ? "exploratory"
            : gain !== null && gain >= protocol.minGain
              ? "eligible"
              : "target-missed";
  return {
    state,
    verdict,
    pairs,
    wins,
    losses,
    ties,
    incomplete: count("incomplete"),
    mixed: count("mixed"),
    baselineRate: rate("baseline"),
    candidateRate: rate("candidate"),
    gain,
    costUsd,
    checkRegressions,
    tasks,
  };
}
