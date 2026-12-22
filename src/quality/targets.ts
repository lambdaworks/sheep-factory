import { hash } from "../digest.ts";
import { canonical } from "../factory/profile.ts";
import type { Manifest } from "../factory/resolve.ts";
import type { ResolvedScorer } from "../factory/scorers.ts";
import type { Run } from "../delivery/records.ts";
import type { Store } from "../storage/store.ts";

export type ScoredResult =
  | { kind: "task" }
  | {
      kind: "stage" | "worker";
      stage: string;
      worker: string;
      attempt: number;
      evidence: string;
    };

export function stageResults(
  store: Store,
  { stages, start }: Manifest["blueprint"],
  r: Run,
) {
  const keys = new Map<string, string>();
  const scope =
    typeof start === "string"
      ? start
      : r.routeLog?.find((edge) => edge.from === "start")?.to;
  if (scope) keys.set(scope, "scope");
  const review = stages.find((s) => s.gates?.disposition)!;
  keys.set(review.name, "review");
  if (Array.isArray(review.to)) keys.set(review.to[0]!.stage, "build");
  for (const report of r.reports ?? [])
    keys.set(report.name, report.evidenceKey ?? "analysis-" + report.index);
  const read = store.db.prepare(
    "SELECT max(attempt) AS attempt FROM delivery_evidence WHERE project_id=? AND run_id=? AND stage=? AND digest=?",
  );
  return stages.flatMap(({ name, worker }) => {
    const key = keys.get(name),
      evidence = key && r.evidence[key];
    if (!evidence) return [];
    const row = read.get(store.projectId, r.runId, key, evidence);
    if (row?.attempt == null) return [];
    return [{ stage: name, worker, attempt: Number(row.attempt), evidence }];
  });
}

export function scoredResults(
  scorer: ResolvedScorer,
  results: ReturnType<typeof stageResults>,
): ScoredResult[] {
  const { target } = scorer;
  if (!target) return [{ kind: "task" }];
  return results
    .filter((r) => target.names.includes(r[target.kind]))
    .map((r) => ({ kind: target.kind, ...r }));
}

export function subject(version: string, result: ScoredResult) {
  return hash(
    canonical([version, result.kind === "task" ? null : result.stage]),
  );
}
