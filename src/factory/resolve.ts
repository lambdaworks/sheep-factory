import { expand } from "./components.ts";
import type { Access, Components } from "./shared-source.ts";
import { executionRequirements } from "./requirements.ts";
import { graph } from "./blueprint.ts";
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
  type Scorer,
} from "./portable.ts";
type Controls = {
  version: 1;
  maxAttempts?: number;
  checks?: string[];
  shadowThreshold?: number;
  shadowSamplingRate?: number;
};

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

function checkPermissions(
  file: string,
  p: Permissions,
  path = "",
  worker = false,
) {
  if (!worker && p.runner != null)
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
  if (!worker && p.hooks?.length)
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
        .entries(file.slice(0, -"/worker.md".length))
        .some((entry) => !["worker.md", "skills"].includes(entry))
    )
      unsupported(
        file,
        "/",
        "Use worker.md and a local skills directory only.",
      );
    checkPermissions(
      rootFile,
      {
        secrets: w.secrets === undefined ? defaults.secrets : [],
        mcpServers: w.mcpServers === undefined ? defaults.mcpServers : {},
      },
      f.agentDefaults ? "/agentDefaults" : "/workerDefaults",
    );
    checkPermissions(file, w, "", true);
    const local = skills(source, file.slice(0, -"worker.md".length) + "skills");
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
function executionPlan(
  tree: ResolvedFactory,
  original: Source,
  components?: Components,
) {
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
  checkPermissions(rootFile, { ...f, hooks: [] });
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

  const execution = executionRequirements(tree);
  const manifest = {
    ...identity(original),
    ...(components ? { components } : {}),
    ...(execution ? { execution } : {}),
    adapters: workflowAdapters(
      blueprint.stages.length,
      !!blueprint.plan,
      blueprint.stages.some((s) => s.gateOrder),
      !!execution,
      !!components,
    ),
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
  return {
    source: original,
    effective: source,
    manifest,
    revision: hash(canonical(manifest)),
  };
}

function identity(source: Source) {
  const files = [...source.files.keys()]
    .sort()
    .map((path) => ({ path, digest: hash(source.files.get(path)!) }));
  const sourceDigest = hash(canonical(files));
  return { upstream, sourceDigest, files };
}
export type Manifest = ReturnType<typeof executionPlan>["manifest"];

export function inspectFactory(
  directory: string,
  access: Access = {},
  addition?: { alias: string; yaml: string },
) {
  const source = new Source(directory);
  discover(source);
  if (addition) {
    const file = "imports/" + addition.alias + ".yaml";
    if (
      !/^[a-zA-Z0-9_-]{1,64}$/.test(addition.alias) ||
      Buffer.byteLength(addition.yaml) > 65536
    )
      invalid(
        "imports",
        "/",
        "Use a short alias with letters, digits, underscores or dashes and up to 64 KiB of YAML.",
      );
    if (
      [...source.files.keys()].some(
        (path) => path.toLowerCase() === file.toLowerCase(),
      )
    )
      invalid(file, "/", "Choose a new import alias.");
    source.files.set(file, Buffer.from(addition.yaml));
  }
  let name = "Factory source";
  let diagnostics: Diagnostic[] = [];
  try {
    const expansion = [...source.files.keys()].some((f) =>
      f.startsWith("imports/"),
    )
      ? expand(source, access)
      : undefined;
    const parsed = parseFactory(expansion?.tree ?? source);
    name = parsed.factory.name;
    const tree = resolveReferences(parsed, !!expansion);
    diagnostics = tree.diagnostics;
    diagnostics.push(...capabilityIssues(tree));
    return executionPlan(tree, source, expansion?.components);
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
    return {
      source,
      effective: source,
      manifest,
      revision: hash(canonical(manifest)),
    };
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

export function resolveFactory(directory: string, access: Access = {}) {
  const result = inspectFactory(directory, access);
  const { manifest } = result;
  if ("inspection" in manifest) fail(blocking(manifest.diagnostics)!);
  return { ...result, manifest };
}
