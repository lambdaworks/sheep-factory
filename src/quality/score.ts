import { hash } from "../digest.ts";
import type { Run } from "../delivery/records.ts";
import type { ResolvedScorer } from "../factory/scorers.ts";

export const evaluator = "checks-v1";
export function sampled(task: string, version: string, rate: number) {
  return (
    (parseInt(hash(JSON.stringify([task, version])).slice(0, 12), 16) /
      2 ** 48) *
      100 <
    rate
  );
}
export function facts(r: Run) {
  return {
    reproduced: r.regression ? r.regression.exit === 1 : null,
    passed: r.check?.empty ? null : r.check?.exit === 0,
    blocking: r.review!.findings.filter((f) => f.severity === "blocking")
      .length,
    notes: r.review!.findings.filter((f) => f.severity === "note").length,
  };
}
export function judge(inputs: ReturnType<typeof facts>, threshold: number) {
  const { reproduced, passed, blocking, notes } = inputs;
  const components = [
    ...(reproduced === null ? [] : [reproduced ? 3 : 0]),
    passed ? (reproduced === null ? 7 : 4) : 0,
    blocking === 0 ? 2 : 0,
    notes === 0 ? 1 : 0,
  ];
  const value = components.reduce((a, b) => a + b, 0);
  return {
    model: "local",
    version: evaluator,
    inputs,
    rubric:
      reproduced === null
        ? "Passing suite 7, no blocking findings 2, no notes 1"
        : "Reproduction 3, passing suite 4, no blocking findings 2, no notes 1",
    label: value >= threshold ? "accept" : "hold",
    value,
    threshold,
    scale: 10,
    recommend: value >= threshold,
    rationale: "Points earned in rubric order · " + components.join(", "),
    costUsd: 0,
  };
}
export function classify(scorer: ResolvedScorer, result: unknown) {
  const answer = result as { label?: unknown; rationale?: unknown } | null;
  const label = scorer.labels.find((l) => l.value === answer?.label);
  if (
    !label ||
    typeof answer?.rationale !== "string" ||
    !answer.rationale.trim() ||
    answer.rationale.length > 2048
  )
    return { status: "invalid-label" };
  return {
    status: "scored",
    label: label.value,
    value: label.score,
    threshold: scorer.passingScore,
    scale: 1,
    passed: label.score >= scorer.passingScore,
    rationale: answer.rationale,
  };
}
