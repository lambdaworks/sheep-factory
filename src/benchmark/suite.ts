import {
  herdrControls,
  invalid,
  mapping,
  schemaErrors,
  unsupported,
  validateSchema,
  type Source,
} from "../factory/source.ts";
import { normalize } from "../improve/replay.ts";

type Repo = { owner: string; name: string; codeForge?: string };
type Ref = { owner: string; repo: string; codeForge: string; ref: string };
export type Case = { id: string; bugId: string; prompt: string };
export type Limits = {
  version: 1;
  taskFamily: string;
  discovery: Case[];
  repetitions: number;
  timeoutMs: number;
  maxTrials: number;
  costCeilingUsd: number;
  protocol?: {
    metric: "acceptance";
    minPairs: number;
    observationWindow?: number;
    minGain: number;
    maxLosses: number;
    maxCheckRegressions: 0;
  };
};
type TaskSettings = {
  version: 1;
  bugId: string;
  files: string[];
  checks: string;
  acceptance: string;
};
const slug = /^[a-z0-9][a-z0-9_-]{0,63}$/;
export function overlaps(a: Case, b: Case) {
  return (
    normalize(a.id) === normalize(b.id) ||
    normalize(a.bugId) === normalize(b.bugId) ||
    normalize(a.prompt) === normalize(b.prompt)
  );
}
function task(source: Source, dir: string, id: string, repo: Repo) {
  const file = dir + "/tasks/" + id + ".yaml";
  const data = validateSchema<{
    title: string;
    prompt: string;
    successCriteria: string;
    startingRepoRefs?: (string | Ref)[];
    "x-herdr"?: unknown;
  }>(file, "benchmark-task", mapping(file, source.read(file)));
  const opts = data["x-herdr"];
  // The rules live in schemas/herdr-benchmark-task.schema.json.
  const settings = herdrControls<TaskSettings>("benchmark-task");
  if (!settings(opts)) invalid(file, "/x-herdr", schemaErrors(settings.errors));
  if (
    new Set(opts.files.map((f) => f.toLowerCase())).size !== opts.files.length
  )
    invalid(
      file,
      "/x-herdr/files",
      "Use distinct case-insensitive module paths.",
    );
  const ref = data.startingRepoRefs?.[0];
  if (!ref || data.startingRepoRefs?.length !== 1)
    invalid(
      file,
      "/startingRepoRefs",
      "Pin one repository at a full commit SHA.",
    );
  const pin =
    typeof ref === "string"
      ? ref
      : ref.codeForge + ":" + ref.owner + "/" + ref.repo + "@" + ref.ref;
  if (
    !repo.codeForge ||
    pin.slice(0, -40) !==
      repo.codeForge + ":" + repo.owner + "/" + repo.name + "@"
  )
    invalid(
      file,
      "/startingRepoRefs",
      "Pin the declared repository and forge.",
    );
  if (
    !normalize(data.prompt) ||
    !normalize(opts.bugId) ||
    !data.successCriteria.trim() ||
    !data.title.trim()
  )
    invalid(
      file,
      "/",
      "Supply a distinct request, title, bug identity and success criteria.",
    );
  return {
    id,
    title: data.title,
    prompt: data.prompt,
    successCriteria: data.successCriteria,
    commit: pin.slice(-40).toLowerCase(),
    ...opts,
  };
}

export function suites(
  source: Source,
  repo: Repo,
  stage: { name: string; worker: string },
) {
  const names = new Set<string>();
  return source.entries("benchmarks").map((id) => {
    const dir = "benchmarks/" + id,
      file = dir + "/suite.yaml";
    if (!slug.test(id)) invalid(file, "/", "Use a lowercase benchmark slug.");
    const suite = validateSchema<{
      name: string;
      worker?: string;
      stage?: string;
      tasks?: string[];
      correctnessScorer?: unknown;
      configurations?: unknown;
      "x-herdr"?: unknown;
    }>(file, "benchmark-suite", mapping(file, source.read(file)));
    if (
      (suite.worker !== stage.worker && suite.stage !== stage.name) ||
      suite.correctnessScorer ||
      suite.configurations
    )
      unsupported(
        file,
        "/",
        "Target only the builder worker or its stage with the frozen local judge.",
      );
    const key = normalize(suite.name);
    if (!key || names.has(key))
      invalid(file, "/name", "Choose a unique suite name.");
    names.add(key);
    const config = suite["x-herdr"];
    // The rules live in schemas/herdr-benchmark-suite.schema.json.
    const limits = herdrControls<Limits>("benchmark-suite");
    if (!limits(config)) invalid(file, "/x-herdr", schemaErrors(limits.errors));
    if (
      config.protocol?.observationWindow !== undefined &&
      config.protocol.observationWindow < config.protocol.minPairs
    )
      invalid(
        file,
        "/x-herdr/protocol/observationWindow",
        "Observe at least minPairs comparable tasks.",
      );
    const entries = source.entries(dir + "/tasks");
    if (
      !suite.tasks?.length ||
      suite.tasks.length > 100 ||
      entries.length !== suite.tasks.length ||
      suite.tasks.some((t) => !slug.test(t) || !entries.includes(t + ".yaml"))
    )
      invalid(
        file,
        "/tasks",
        "List every task file exactly once using 1 to 100 lowercase slugs.",
      );
    const builder = dir + "/builder.mjs";
    if (!source.read(builder).trim() || source.entries(dir).length !== 3)
      invalid(
        file,
        "/",
        "Include only suite.yaml, tasks and a standalone builder.mjs.",
      );
    const tasks = suite.tasks.map((t) => task(source, dir, t, repo));
    const seen: Case[] = [];
    for (const item of [...config.discovery, ...tasks]) {
      if (
        !normalize(item.id) ||
        !normalize(item.prompt) ||
        !normalize(item.bugId) ||
        seen.some((other) => overlaps(item, other))
      )
        invalid(
          file,
          "/tasks",
          "Separate discovery and holdout tasks by ID, request and bug.",
        );
      seen.push(item);
    }
    return { id, name: suite.name, builder, config, tasks };
  });
}
export type Suite = ReturnType<typeof suites>[number];
