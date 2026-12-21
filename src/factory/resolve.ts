import { suites } from "../benchmark/suite.ts";
import {
  checkRegistry,
  workflowAdapters,
  buildIndex,
  canonical,
} from "./profile.ts";
import { hash } from "../digest.ts";
import {
  Source,
  invalid,
  FactoryError,
  rootFile,
  unsupported,
  upstream,
  controlIssue,
  herdrControls,
} from "./source.ts";

import {
  discover,
  parseFactory,
  resolveReferences,
  blocking,
  fail,
  type Diagnostic,
  type ResolvedFactory,
  type Permissions,
  capabilityIssues,
  type Harness,
  type Stage,
  type Scorer,
} from "./portable.ts";
type Controls = {
  version: 1;
  maxAttempts?: number;
  checks?: string[];
  shadowThreshold?: number;
  shadowSamplingRate?: number;
};

// The rules live in schemas/sheep-factory.schema.json, shared with editors.
function controls(value: unknown = { version: 1 }) {
  const check = herdrControls<Controls>("factory");
  if (!check(value)) controlIssue(rootFile, "/x-herdr", check.errors![0]!);
  const {
    maxAttempts = 3,
    checks = ["node-test"],
    shadowThreshold,
    shadowSamplingRate,
  } = value;
  return {
    version: 1,
    maxAttempts,
    shadowThreshold,
    shadowSamplingRate,
    checks: checks.map((key) => checkRegistry.get(key)!),
  };
}

function skills(source: Source, dir: string) {
  const entries = source.entries(dir).map((name) => {
    const file = dir + "/" + name + "/SKILL.md";
    if (!source.files.has(file))
      invalid(file, "/", "Provide a SKILL.md in each skill folder.");
    if (source.entries(dir + "/" + name).length !== 1)
      unsupported(
        file,
        "/",
        "Use a standalone SKILL.md without auxiliary files in this profile.",
      );
    return [name, file];
  });
  return Object.fromEntries(entries) as Record<string, string>;
}

function checkPermissions(file: string, p: Permissions, path = "") {
  if (p.runner != null)
    unsupported(
      file,
      path + "/runner",
      "Custom runners require a runner adapter.",
    );
  if (p.networkPolicy != null)
    unsupported(
      file,
      path + "/networkPolicy",
      "This adapter cannot enforce network policies, including deny-all.",
    );
  if (p.hooks?.length)
    unsupported(file, path + "/hooks", "This adapter cannot enforce hooks.");
  if (p.secrets?.length)
    unsupported(file, path + "/secrets", "Secret provisioning is unavailable.");
  if (p.mcpServers && Object.keys(p.mcpServers).length)
    unsupported(
      file,
      path + "/mcpServers",
      "MCP server provisioning is unavailable.",
    );
}

function harness(file: string, tree: ResolvedFactory) {
  const { harness: h, override, inherit } = tree.harnesses.get(file)!;
  const location = (key: keyof Harness): [string, string] =>
    override?.[key] == null && inherit
      ? [
          rootFile,
          (tree.factory.agentDefaults
            ? "/agentDefaults/harness/"
            : "/workerDefaults/harness/") + key,
        ]
      : [file, "/harness/" + key];
  if (h.type !== "codex")
    unsupported(...location("type"), "Only the codex adapter is available.");
  if (h.model == null)
    invalid(
      file,
      "/harness/model",
      "Specify a model when switching harness type.",
    );
  if (h.auth != null)
    unsupported(
      ...location("auth"),
      "Explicit credential selection is unavailable.",
    );
  if (
    h.reasoningLevel &&
    !["minimal", "low", "medium", "high", "xhigh"].includes(h.reasoningLevel)
  )
    unsupported(
      ...location("reasoningLevel"),
      "Choose a supported Codex reasoning level.",
    );
  return {
    type: h.type,
    model: h.model,
    reasoningLevel: h.reasoningLevel || null,
  };
}

function workers(tree: ResolvedFactory) {
  const { source, factory: f } = tree;
  const shared = skills(source, "skills");
  const defaults = f.workerDefaults;
  const resolved = [...tree.workers].map(([name, { file, data: w, body }]) => {
    if (
      source
        .entries("workers/" + name)
        .some((entry) => !["worker.md", "skills"].includes(entry))
    )
      unsupported(
        file,
        "/",
        "Use worker.md and a local skills directory only.",
      );
    // An explicit empty collection on a worker replaces its default.
    // Factory-wide restrictions are checked separately and cannot be cleared.
    checkPermissions(
      rootFile,
      {
        runner: w.runner == null ? defaults.runner : null,
        secrets: w.secrets === undefined ? defaults.secrets : [],
        mcpServers: w.mcpServers === undefined ? defaults.mcpServers : {},
        hooks: w.hooks === undefined ? defaults.hooks : [],
      },
      f.agentDefaults ? "/agentDefaults" : "/workerDefaults",
    );
    checkPermissions(file, w);
    const local = skills(source, "workers/" + name + "/skills");
    return [
      name,
      {
        role: w.workerRole ?? "custom",
        file,
        body,
        harness: harness(file, tree),
        skills: { ...shared, ...local },
      },
    ] as const;
  });
  return Object.fromEntries(resolved);
}

function graph(tree: ResolvedFactory, staff: ReturnType<typeof workers>) {
  const { factory: f, prompts } = tree;
  const b = f.blueprint;
  const at = "/blueprint";
  if (!b || b.extends)
    unsupported(rootFile, at, "Use an explicit local blueprint.");
  const stages = b.stages,
    keys = Object.keys(stages);
  for (const [name, s] of Object.entries(stages))
    if (s.extends || s.stages)
      unsupported(
        rootFile,
        at + "/stages/" + name,
        "Use a flat graph of local stages.",
      );
  const message =
    "Use a linear workflow from foreman scope through Build to independent review with one unconditional disposition gate. Rework must return to Build.";
  if (keys.length < 3 || typeof b.start.to !== "string")
    unsupported(rootFile, at, message);
  const order = new Set<string>();
  let cursor = b.start.to;
  while (true) {
    if (cursor === "end" || order.has(cursor))
      unsupported(rootFile, at, message);
    order.add(cursor);
    const current: Stage = stages[cursor]!;
    if (Array.isArray(current.to)) break;
    if (current.gates) unsupported(rootFile, at, message);
    cursor = current.to;
  }
  const review = stages[cursor]!;
  if (
    order.size !== keys.length ||
    stages[b.start.to]!.worker !== b.worker ||
    !Array.isArray(review.to) ||
    review.to.length !== 2
  )
    unsupported(rootFile, at, message);
  const buildName = review.to[0]!.stage;
  if (!order.has(buildName) || buildName === cursor || buildName === b.start.to)
    unsupported(rootFile, at, message);
  const build = stages[buildName]!;
  const role = (name: string, workerRole: string, custom: string) =>
    staff[name]!.role === workerRole ||
    (staff[name]!.role === "custom" && name === custom);
  if (
    !role(build.worker, "implement", "builder") ||
    !role(review.worker, "review", "reviewer") ||
    !review.gates?.disposition ||
    Object.keys(review.gates).length !== 1 ||
    review.gates.disposition.when !== undefined ||
    review.to[1]?.stage !== "end" ||
    review.to.some((e) => !e.when.trim())
  )
    unsupported(rootFile, at, message);
  return {
    worker: b.worker,
    start: b.start.to,
    stages: [...order].map((name) => {
      const stage = stages[name]!;
      return {
        name,
        ...stage,
        prompt: prompts.get(name)!,
        mode: stage.worker === b.worker ? "inline" : "child",
      };
    }),
  };
}

function taskScorer(tree: ResolvedFactory) {
  const defaults = tree.factory.scorerDefaults;
  const scorers = [...tree.documents.values()].filter(
    (r) => r.kind === "scorer",
  );
  if (!scorers.length) return;
  if (scorers.length > 1)
    unsupported(scorers[1]!.file, "/", "Use one uniquely named task scorer.");
  const { file, data, body } = scorers[0]!;
  const spec = data as Scorer;
  if (spec.scopeMode !== "task")
    unsupported(file, "/scopeMode", "Select the task target only.");
  checkPermissions(file, spec);
  const { labels, passingScore } = spec;
  if (!spec.name.trim()) invalid(file, "/name", "Give the scorer a name.");
  const model = spec.model ?? defaults?.model;
  if (!model?.trim())
    unsupported(file, "/model", "Set model here or in scorerDefaults.");
  if (
    model === "herdr-checks-v1" &&
    (labels.length !== 2 ||
      !labels.some((l) => l.value === "clean" && l.score >= passingScore) ||
      !labels.some((l) => l.value === "needs-work" && l.score < passingScore))
  )
    invalid(
      file,
      "/labels",
      "The local checks scorer requires clean and needs-work labels.",
    );
  const resolved = {
    name: spec.name,
    model,
    labels,
    passingScore,
    samplingRate: spec.samplingRate ?? 100,
    rubric: body,
  };
  return { ...resolved, version: hash(canonical(resolved)) };
}
export type TaskScorer = NonNullable<ReturnType<typeof taskScorer>>;
function executionPlan(tree: ResolvedFactory) {
  const { source, factory: f } = tree;
  const problem = blocking(tree.diagnostics);
  if (problem) fail(problem);
  if (f.cloudProviders !== undefined || f.integrations !== undefined)
    unsupported(
      rootFile,
      f.cloudProviders !== undefined ? "/cloudProviders" : "/integrations",
      "Cloud and hosted integrations are unavailable.",
    );
  if (
    f.repositories.length !== 1 ||
    f.repositories[0]?.deferred ||
    (f.codeForges?.length ?? 0) > 1
  )
    unsupported(
      rootFile,
      "/repositories",
      "Declare one local, non-deferred repository and at most one forge.",
    );
  const repository = f.repositories[0]!;
  checkPermissions(rootFile, f);
  if (f.scorerDefaults)
    checkPermissions(rootFile, f.scorerDefaults, "/scorerDefaults");
  const settings = controls(f["x-herdr"]);
  const staff = workers(tree);
  const blueprint = graph(tree, staff);
  const scorer = taskScorer(tree);
  const benchmarks = suites(
    source,
    repository,
    blueprint.stages[buildIndex(blueprint.stages)]!,
  );

  const manifest = {
    ...identity(source),
    adapters: workflowAdapters(blueprint.stages.length),
    ...(tree.diagnostics.length ? { diagnostics: tree.diagnostics } : {}),
    name: f.name,
    repository,
    settings,
    workers: staff,
    ...(tree.automations.length ? { automations: tree.automations } : {}),
    blueprint,
    scorerDefaults: f.scorerDefaults ?? {},
    scorer,
    ...(benchmarks.length ? { benchmarks } : {}),
  };
  return { source, manifest, revision: hash(canonical(manifest)) };
}

function identity(source: Source) {
  const files = [...source.files.keys()]
    .sort()
    .map((path) => ({ path, digest: hash(source.files.get(path)!) }));
  const sourceDigest = hash(canonical(files));
  return { upstream, sourceDigest, files };
}
export type Manifest = ReturnType<typeof executionPlan>["manifest"];

// An inspection snapshot deliberately has no adapters, check plan or dispatch graph.
export function inspectFactory(directory: string) {
  const source = new Source(directory);
  discover(source);
  let name = "Factory source";
  let diagnostics: Diagnostic[] = [];
  try {
    const parsed = parseFactory(source);
    name = parsed.factory.name;
    const tree = resolveReferences(parsed);
    diagnostics = tree.diagnostics;
    diagnostics.push(...capabilityIssues(tree));
    return executionPlan(tree);
  } catch (error) {
    if (!(error instanceof FactoryError)) throw error;
    const issue = error.diagnostic;
    if (
      !diagnostics.some(
        (d) =>
          d.file === issue.file &&
          d.field === issue.field &&
          d.code === issue.code,
      )
    )
      diagnostics.push(issue);
    const manifest = {
      ...identity(source),
      name,
      inspection: true as const,
      diagnostics,
    };
    return { source, manifest, revision: hash(canonical(manifest)) };
  }
}
export type Inspection = ReturnType<typeof inspectFactory>;
export type SnapshotManifest = Inspection["manifest"];

export function compatibility(manifest: SnapshotManifest) {
  const diagnostics = manifest.diagnostics ?? [];
  const blocker = blocking(diagnostics);
  return {
    valid:
      !blocker ||
      (blocker.code === "unsupported" && blocker.field !== "/schemaVersion"),
    executable: !("inspection" in manifest),
    diagnostics,
  };
}

export function resolveFactory(directory: string) {
  const result = inspectFactory(directory);
  const { manifest } = result;
  if ("inspection" in manifest) fail(blocking(manifest.diagnostics)!);
  return { ...result, manifest };
}
