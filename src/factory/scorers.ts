import { hash } from "../digest.ts";
import type { PlannedStage } from "./blueprint.ts";
import { buildIndex, canonical } from "./profile.ts";
import type { Permissions, ResolvedFactory, Scorer } from "./portable.ts";
import { invalid, unsupported } from "./source.ts";

export const localScorer = "herdr-checks-v1";
type Target = { kind: "stage" | "worker"; names: string[] };
export type ResolvedScorer = {
  name: string;
  model: string;
  labels: Scorer["labels"];
  passingScore: number;
  samplingRate: number;
  rubric: string;
  target?: Target;
  version: string;
  file?: string;
};

function checkLocal(file: string, spec: Scorer, stages: PlannedStage[]) {
  const { labels, passingScore } = spec;
  if (
    labels.length !== 2 ||
    !labels.some((l) => l.value === "clean" && l.score >= passingScore) ||
    !labels.some((l) => l.value === "needs-work" && l.score < passingScore)
  )
    invalid(
      file,
      "/labels",
      "The local checks scorer requires clean and needs-work labels.",
    );
  const build = stages[buildIndex(stages)]!;
  const message =
    "The local checks scorer can only measure Build results. Set a scorer model for other stages or workers.";
  spec.stages?.forEach((name, i) => {
    if (name !== build.name) unsupported(file, "/stages/" + i, message);
  });
  spec.workers?.forEach((name, i) => {
    if (
      name !== build.worker ||
      stages.some((s) => s.worker === name && s.name !== build.name)
    )
      unsupported(file, "/workers/" + i, message);
  });
}

export function resolveScorers(
  tree: ResolvedFactory,
  stages: PlannedStage[],
  checkPermissions: (file: string, p: Permissions) => void,
) {
  const defaults = tree.factory.scorerDefaults;
  const scorers = [...tree.documents.values()]
    .filter((r) => r.kind === "scorer")
    .map(({ file, data, body }): ResolvedScorer => {
      const spec = data as Scorer;
      checkPermissions(file, spec);
      if (!spec.name.trim()) invalid(file, "/name", "Give the scorer a name.");
      const model = spec.model ?? defaults?.model;
      if (!model?.trim())
        return unsupported(
          file,
          "/model",
          "Set model here or in scorerDefaults.",
        );
      if (model === localScorer) checkLocal(file, spec, stages);
      const target: Target | undefined = spec.stages
        ? { kind: "stage", names: spec.stages }
        : spec.workers
          ? { kind: "worker", names: spec.workers }
          : undefined;
      const resolved = {
        name: spec.name,
        model,
        labels: spec.labels,
        passingScore: spec.passingScore,
        samplingRate: spec.samplingRate ?? 100,
        rubric: body,
        ...(target ? { target } : {}),
      };
      return { ...resolved, version: hash(canonical(resolved)), file };
    });
  const task = scorers.find((s) => !s.target);
  const { file: _, ...scorer } = task ?? {};
  return {
    scorer: task ? (scorer as ResolvedScorer) : undefined,
    ...(scorers.length > 1 || (scorers.length && !task) ? { scorers } : {}),
  };
}

export function allScorers(manifest: {
  scorer?: ResolvedScorer;
  scorers?: ResolvedScorer[];
}) {
  return manifest.scorers ?? (manifest.scorer ? [manifest.scorer] : []);
}

export function taskScorerFile(manifest: {
  files: { path: string }[];
  scorer?: ResolvedScorer;
  scorers?: ResolvedScorer[];
}) {
  if (manifest.scorers) {
    const file = manifest.scorers.find((s) => !s.target)?.file;
    return manifest.files.find((f) => f.path === file)?.path;
  }
  return manifest.files.find((f) => /^scorers\/[^/]+\/scorer\.md$/.test(f.path))
    ?.path;
}
