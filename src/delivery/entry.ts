import { id } from "../contract.ts";
import type { Manifest } from "../factory/resolve.ts";
import type { Store } from "../storage/store.ts";
import { requireState } from "./git.ts";
import { load, verifyEvidence } from "./records.ts";
import { buildIndex } from "../factory/profile.ts";

export type Target = { worker: string } | { stage: string; sourceRun: string };
export type Entry = {
  target: Target;
  worker: string;
  stage?: string;
  sourceRun?: string;
  digest?: string;
};

export function sourceEvidence(
  store: Store,
  sourceRun: string,
  expected?: string,
) {
  const run = load(store, id(sourceRun));
  requireState(
    run.root === store.projectRoot &&
      run.state === "accepted" &&
      run.candidate &&
      run.check?.exit === 0 &&
      run.gate?.candidateDigest === run.candidate.digest &&
      (!expected || expected === run.gate.evidenceDigest),
    "Choose an accepted run from this checkout with its patch and passing checks.",
  );
  verifyEvidence(store, run);
  return {
    runId: sourceRun,
    digest: run.gate.evidenceDigest,
    diff: run.candidate.diff,
    check: run.check,
    regression: run.regression,
  };
}

export function entryOptions(manifest: Manifest) {
  const { blueprint: b, workers } = manifest;
  const writer = b.stages[buildIndex(b.stages)]!.worker,
    reviewer = b.stages.find((s) => s.gates?.disposition)!.worker;
  function blocked(name: string) {
    const role = workers[name]!.role;
    if (name === writer || role === "implement")
      return "Build requires a Foreman file scope.";
    if (name === reviewer || role === "review")
      return "Review requires a frozen patch and independent checks.";
    if (!["foreman", "custom"].includes(role))
      return "This worker requires workflow context.";
  }
  return {
    foreman: b.worker,
    workers: Object.keys(workers)
      .filter((name) => name !== b.worker)
      .map((name) => ({ name, issue: blocked(name) })),
    stages: b.stages.map((s) => ({
      name: s.name,
      worker: s.worker,
      offPath: s.offPath,
      prompt: s.prompt,
      outputs: s.outputs,
      issue:
        blocked(s.worker) ??
        (s.parent || s.start
          ? "Start the enclosing workflow to establish its session."
          : !s.offPath || s.to !== "end"
            ? "This stage needs the normal delivery path."
            : s.inputs &&
                !/^(accepted patch and check results|patch and checks)\.?$/i.test(
                  s.inputs.trim(),
                )
              ? "This stage needs additional inputs from its workflow."
              : undefined),
    })),
  };
}

// Direct starts execute one read-only report. They never enter the delivery
// graph with an invented scope, session, candidate or owner decision.
export function resolveEntry(
  store: Store,
  manifest: Manifest,
  value: unknown,
): Entry | undefined {
  if (value === undefined) return;
  requireState(
    value && typeof value === "object" && !Array.isArray(value),
    "Choose a worker or a stage.",
  );
  const target = value as Record<string, unknown>,
    options = entryOptions(manifest);
  if (Object.hasOwn(target, "worker")) {
    requireState(
      Object.keys(target).length === 1 && typeof target.worker === "string",
      "Choose a single worker without overrides.",
    );
    if (target.worker === options.foreman) return;
    const worker = options.workers.find((w) => w.name === target.worker);
    requireState(
      worker && !worker.issue,
      worker?.issue ?? "Unknown worker in this revision.",
    );
    return { target: { worker: worker.name }, worker: worker.name };
  }
  requireState(
    Object.keys(target).every((k) => ["stage", "sourceRun"].includes(k)),
    "Remove per-run overrides when targeting a stage.",
  );
  const stage = options.stages.find((s) => s.name === target.stage);
  requireState(
    stage && !stage.issue,
    stage?.issue ?? "Unknown stage in this revision.",
  );
  requireState(
    target.sourceRun,
    "Select an accepted source run with a patch and check results.",
  );
  const sourceRun = id(target.sourceRun);
  const { digest } = sourceEvidence(store, sourceRun);
  return {
    target: { stage: stage.name, sourceRun },
    stage: stage.name,
    worker: stage.worker,
    sourceRun,
    digest,
  };
}
