import type { Store } from "../storage/store.ts";
import { transaction } from "../storage/database.ts";
import { showFactory } from "../factory/revisions.ts";
import type { Run } from "../delivery/records.ts";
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

// The gate is already committed. A racing owner decision wins by delivery version.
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
      process.env.HERDR_FACTORY_SCORING === "off" ||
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
  } catch {
    // A missing record becomes a coverage gap. Never change delivery state on a scoring error.
  }
}

export function completed(store: Store, r: Run) {
  const start = performance.now();
  const { scorer } = showFactory(store, r.revision).manifest;
  if (!scorer) return;
  const meta = {
    version: scorer.version,
    model: scorer.model,
    rubric: scorer.rubric,
    name: scorer.name,
    rate: scorer.samplingRate,
    sampleKey: store.projectId + "/" + (r.logicalTask ?? r.runId),
    inputs: {
      candidate: r.candidate?.digest,
      attempts: r.attempt + (r.priorBuilds ?? 0),
      checks: facts(r),
      evidence: r.evidence,
    },
  };
  const save = (data: object) =>
    append(store, r, "task", r.runId, {
      ...meta,
      ...data,
      latencyMs: Math.round(performance.now() - start),
    });
  if (process.env.HERDR_FACTORY_SCORING === "off")
    return save({ status: "disabled" });
  if (!sampled(meta.sampleKey, scorer.version, scorer.samplingRate))
    return save({ status: "unsampled" });
  if (scorer.model === "herdr-checks-v1") {
    const c = meta.inputs.checks;
    const clean =
      meta.inputs.attempts === 1 &&
      c.reproduced !== false &&
      c.passed &&
      !c.blocking;
    return save({
      ...classify(scorer, {
        label: clean ? "clean" : "needs-work",
        rationale: `${meta.inputs.attempts} attempt(s), reproduced ${c.reproduced ?? "not applicable"}, suite passed ${c.passed ?? "no tests"}, ${c.blocking} blocking.`,
      }),
      costUsd: 0,
    });
  }
  if (r.adapter !== "codex" || process.env.HERDR_FACTORY_MODEL_SCORES !== "1")
    return save({ status: "disabled" });
  if (!append(store, r, "requested", r.runId, meta)) return;
  // Launch after the enclosing decision and receipt transaction has returned.
  queueMicrotask(() => {
    try {
      const child = spawn(
        process.execPath,
        [
          fileURLToPath(new URL("./task.ts", import.meta.url)),
          store.root,
          r.runId,
          "dispatch",
        ],
        { cwd: r.root, stdio: "ignore", detached: true },
      );
      child.on("error", () => {});
      child.unref();
    } catch {
      /* Expired requests surface as timeouts. */
    }
  });
}
