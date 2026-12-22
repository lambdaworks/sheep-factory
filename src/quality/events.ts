import type { Store } from "../storage/store.ts";
import { transaction } from "../storage/database.ts";
import { showFactory } from "../factory/revisions.ts";
import type { Run } from "../delivery/records.ts";
import {
  allScorers,
  localScorer,
  type ResolvedScorer,
} from "../factory/scorers.ts";
import {
  scoredResults,
  stageResults,
  subject,
  type ScoredResult,
} from "./targets.ts";
import { classify, evaluator, facts, judge, sampled } from "./score.ts";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

export function append(
  store: Store,
  r: Run,
  kind: "shadow" | "task" | "requested" | "started" | "correction" | "cost",
  subject: string,
  payload: unknown,
) {
  return store.db
    .prepare(
      `INSERT INTO quality_events VALUES(?,?,?,?,?,?,?)
 ON CONFLICT(project_id,run_id,kind,subject) DO NOTHING`,
    )
    .run(
      store.projectId,
      r.runId,
      r.version,
      kind,
      subject,
      new Date().toISOString(),
      JSON.stringify(payload),
    ).changes;
}

export function seal(store: Store, r: Run, result: object) {
  const gate = r.gate!;
  transaction(store.db, () => {
    const latest = store.db
      .prepare("SELECT version FROM deliveries WHERE project_id=? AND run_id=?")
      .get(store.projectId, r.runId)!;
    const version = Number(latest.version);
    append(store, { ...r, version }, "shadow", gate.gateId, {
      ...result,
      digest: gate.candidateDigest,
      evidence: gate.evidenceDigest,
      ...(version !== r.version ? { status: "late" } : {}),
    });
  });
}
export function predict(store: Store, r: Run) {
  const started = performance.now();
  try {
    const plan = r.measurement;
    const meta = {
      version: evaluator,
      rate: plan?.rate ?? 100,
      sampleKey: store.projectId + "/" + (r.logicalTask ?? r.runId),
    };
    if (
      process.env.SHEEP_FACTORY_SCORING === "off" ||
      plan?.threshold === undefined
    )
      return seal(store, r, { ...meta, status: "disabled" });
    if (!sampled(meta.sampleKey, evaluator, meta.rate))
      return seal(store, r, { ...meta, status: "unsampled" });
    const prediction = judge(facts(r), plan.threshold);
    const latencyMs = Math.round(performance.now() - started);
    seal(store, r, {
      ...meta,
      ...prediction,
      status: latencyMs > 1000 ? "timeout" : "scored",
      latencyMs,
    });
  } catch {}
}

export function completed(store: Store, r: Run) {
  const { manifest } = showFactory(store, r.revision);
  const scorers = allScorers(manifest);
  if (!scorers.length) return;
  const results = stageResults(store, manifest.blueprint, r);
  const primary = scorers.find((s) => !s.target);
  for (const scorer of scorers)
    for (const result of scoredResults(scorer, results))
      score(
        store,
        r,
        scorer,
        result,
        scorer === primary ? r.runId : subject(scorer.version, result),
      );
}

function score(
  store: Store,
  r: Run,
  scorer: ResolvedScorer,
  result: ScoredResult,
  key: string,
) {
  const start = performance.now();
  const task = store.projectId + "/" + (r.logicalTask ?? r.runId);
  const meta = {
    version: scorer.version,
    model: scorer.model,
    rubric: scorer.rubric,
    name: scorer.name,
    rate: scorer.samplingRate,
    sampleKey: result.kind === "task" ? task : task + "/" + result.stage,
    result,
    inputs: {
      candidate: r.candidate?.digest,
      attempts: r.attempt + (r.priorBuilds ?? 0),
      checks: facts(r),
      evidence: r.evidence,
    },
  };
  const save = (data: object) =>
    append(store, r, "task", key, {
      ...meta,
      ...data,
      latencyMs: Math.round(performance.now() - start),
    });
  if (process.env.SHEEP_FACTORY_SCORING === "off")
    return save({ status: "disabled" });
  if (!sampled(meta.sampleKey, scorer.version, scorer.samplingRate))
    return save({ status: "unsampled" });
  if (scorer.model === localScorer) {
    const c = meta.inputs.checks;
    const clean =
      (result.kind !== "task" || meta.inputs.attempts === 1) &&
      c.reproduced !== false &&
      c.passed &&
      !c.blocking;
    return save({
      ...classify(scorer, {
        label: clean ? "clean" : "needs-work",
        rationale: `${result.kind === "task" ? meta.inputs.attempts + " attempt(s)" : result.stage + " attempt " + result.attempt}, reproduced ${c.reproduced ?? "not applicable"}, suite passed ${c.passed ?? "no tests"}, ${c.blocking} blocking.`,
      }),
      costUsd: 0,
    });
  }
  if (r.adapter !== "codex" || process.env.SHEEP_FACTORY_MODEL_SCORES !== "1")
    return save({ status: "disabled" });
  if (!append(store, r, "requested", key, meta)) return;
  queueMicrotask(() => {
    try {
      const child = spawn(
        process.execPath,
        [
          fileURLToPath(new URL("./task.ts", import.meta.url)),
          store.root,
          r.runId,
          "dispatch",
          key,
        ],
        { cwd: r.root, stdio: "ignore", detached: true },
      );
      child.on("error", () => {});
      child.unref();
    } catch {}
  });
}
