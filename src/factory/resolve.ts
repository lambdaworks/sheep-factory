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
  mapping,
  markdown,
  rootFile,
  unsupported,
  upstream,
  validateSchema,
  controlIssue,
  herdrControls,
} from "./source.ts";

type Repo = {
  owner: string;
  name: string;
  codeForge?: string;
  deferred?: boolean;
};
type Harness = {
  type?: string | null;
  model?: string | null;
  reasoningLevel?: string | null;
  auth?: unknown;
};
type Permissions = {
  networkPolicy?: unknown;
  runner?: string | null;
  secrets?: string[];
  hooks?: unknown[];
  mcpServers?: Record<string, unknown>;
};
type Worker = Permissions & {
  model?: string | null;
  harness?: Harness;
  workerRole?: string | null;
  spawnableBy?: string[];
  extends?: string;
  requiredRepos?: Repo[];
};
type Edge = string | { stage: string; when: string }[];
type Stage = {
  worker: string;
  prompt: string | { file: string };
  inputs?: string;
  outputs?: string;
  to: Edge;
  gates?: Record<string, { when?: string; prompt: string; outputs: string }>;
  extends?: string;
  stages?: unknown;
};
type Factory = Permissions & {
  name: string;
  repositories: Repo[];
  codeForges?: string[];
  workerDefaults: Worker;
  scorerDefaults?: Worker;
  integrations?: unknown;
  cloudProviders?: unknown;
  blueprint?: {
    worker: string;
    start: { to: Edge };
    stages: Record<string, Stage>;
    extends?: string;
  };
  "x-herdr"?: unknown;
};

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
    const { meta } = markdown(file, source.read(file));
    if (meta.name !== name)
      invalid(file, "/name", "Match the skill name to its directory.");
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

function harness(file: string, defaults: Worker, w: Worker) {
  const base = defaults.harness ?? { type: "codex", model: defaults.model };
  const override = w.harness;
  const inherit = override?.type == null || override.type === base.type;
  const h: Harness =
    w.model != null
      ? { type: "codex", model: w.model }
      : {
          type: override?.type ?? base.type,
          model: override?.model ?? (inherit ? base.model : undefined),
          reasoningLevel:
            override?.reasoningLevel === undefined
              ? inherit
                ? base.reasoningLevel
                : undefined
              : override.reasoningLevel,
          auth:
            override?.auth === undefined
              ? inherit
                ? base.auth
                : undefined
              : override.auth,
        };
  const location = (key: keyof Harness): [string, string] =>
    override?.[key] == null && inherit
      ? [rootFile, "/workerDefaults/harness/" + key]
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

function workers(source: Source, f: Factory, repo: Repo) {
  const shared = skills(source, "skills");
  const defaults = f.workerDefaults;
  const resolved = source.entries("workers").map((name) => {
    const file = "workers/" + name + "/worker.md";
    const { meta, body } = markdown(file, source.read(file));
    const w = validateSchema<Worker>(file, "worker", meta);
    if (w.extends) unsupported(file, "/extends", "Define the worker locally.");
    if (w.spawnableBy !== undefined)
      invalid(
        file,
        "/spawnableBy",
        "Remove spawnableBy when using a blueprint.",
      );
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
    for (const ref of w.requiredRepos ?? []) {
      if (
        ref.name !== repo.name ||
        ref.owner !== repo.owner ||
        (ref.codeForge !== undefined && ref.codeForge !== repo.codeForge)
      )
        invalid(
          file,
          "/requiredRepos",
          "Reference the declared repository and forge.",
        );
    }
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
      "/workerDefaults",
    );
    checkPermissions(file, w);
    const local = skills(source, "workers/" + name + "/skills");
    return [
      name,
      {
        role: w.workerRole ?? "custom",
        file,
        body,
        harness: harness(file, defaults, w),
        skills: { ...shared, ...local },
      },
    ] as const;
  });
  if (resolved.filter(([, w]) => w.role === "foreman").length !== 1)
    invalid(
      rootFile,
      "/blueprint/worker",
      "Declare exactly one local foreman.",
    );
  return Object.fromEntries(resolved);
}

const targets = (edge: Edge) =>
  typeof edge === "string" ? [edge] : edge.map((e) => e.stage);
function graph(source: Source, f: Factory, staff: ReturnType<typeof workers>) {
  const b = f.blueprint;
  const at = "/blueprint";
  if (!b || b.extends)
    unsupported(rootFile, at, "Use an explicit local blueprint.");
  if (!Object.hasOwn(staff, b.worker) || staff[b.worker]?.role !== "foreman")
    invalid(rootFile, at + "/worker", "Set the root worker to the foreman.");
  const stages = b.stages;
  const keys = Object.keys(stages);
  const prompts = new Map<string, string>();
  for (const [name, s] of Object.entries(stages)) {
    const field = at + "/stages/" + name;
    if (s.extends || s.stages)
      unsupported(rootFile, field, "Use a flat graph of local stages.");
    if (!Object.hasOwn(staff, s.worker))
      invalid(rootFile, field + "/worker", "Reference an existing worker.");
    const prompt =
      typeof s.prompt === "string" ? s.prompt : source.read(s.prompt.file);
    if (!prompt.trim())
      invalid(rootFile, field + "/prompt", "Provide nonempty instructions.");
    prompts.set(name, prompt);
    for (const dest of targets(s.to))
      if (dest !== "end" && !Object.hasOwn(stages, dest))
        invalid(rootFile, field + "/to", "Reference a sibling stage or end.");
  }
  const queue = targets(b.start.to);
  if (queue.some((name) => !Object.hasOwn(stages, name)))
    invalid(rootFile, at + "/start/to", "Start at a declared stage.");
  const seen = new Set(queue);
  for (const name of seen)
    if (name !== "end")
      for (const next of targets(stages[name]!.to)) seen.add(next);
  if (!seen.has("end"))
    invalid(rootFile, at + "/start", "Provide a path to end.");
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

type Scorer = Permissions & {
  name: string;
  scopeMode?: string;
  passingScore: number;
  samplingRate?: number;
  labels: { value: string; score: number; description?: string }[];
  model?: string;
};
function taskScorer(source: Source, defaults?: Worker) {
  const slugs = source.entries("scorers");
  if (!slugs.length) return;
  if (slugs.length > 1)
    unsupported("scorers", "/", "Use one uniquely named task scorer.");
  const directory = "scorers/" + slugs[0],
    file = directory + "/scorer.md";
  if (source.entries(directory).length !== 1)
    invalid(file, "/", "Provide a standalone scorer.md.");
  const { meta, body } = markdown(file, source.read(file));
  const spec = validateSchema<Scorer>(file, "scorer", meta);
  if (spec.scopeMode !== "task")
    unsupported(file, "/scopeMode", "Select the task target only.");
  checkPermissions(file, spec);
  const { labels, passingScore } = spec;
  if (!spec.name.trim()) invalid(file, "/name", "Give the scorer a name.");
  const values = new Set(labels.map((l) => l.value.trim()));
  if (
    values.size !== labels.length ||
    values.has("") ||
    !labels.some((l) => l.score >= passingScore) ||
    !labels.some((l) => l.score < passingScore)
  )
    invalid(
      file,
      "/labels",
      "Use distinct labels above or at the passing score and below it.",
    );
  const model = spec.model ?? defaults?.model;
  if (!model?.trim())
    invalid(file, "/model", "Set model here or in scorerDefaults.");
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
export function resolveFactory(directory: string) {
  const source = new Source(directory);
  const data = mapping(rootFile, source.read(rootFile));
  if (
    data.schemaVersion !== undefined &&
    data.schemaVersion !== upstream.version
  )
    unsupported(rootFile, "/schemaVersion", "Use Open Factory 0.2.0.");
  const f = validateSchema<Factory>(rootFile, "factory", data);
  for (const name of source.entries("")) {
    if (["automations", "runners", "webhooks"].includes(name))
      unsupported(name, "/", "This resource requires a later adapter.");
    if (name.toLowerCase() === "factory.yml")
      invalid(name, "/", "Keep a single factory.yaml.");
  }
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
  const declared = f.repositories[0]!;
  if (
    f.codeForges?.[0] &&
    declared.codeForge &&
    declared.codeForge !== f.codeForges[0]
  )
    invalid(rootFile, "/repositories/0/codeForge", "Use the declared forge.");
  const repository = {
    ...declared,
    codeForge: declared.codeForge ?? f.codeForges?.[0],
  };
  checkPermissions(rootFile, f);
  if (f.scorerDefaults)
    checkPermissions(rootFile, f.scorerDefaults, "/scorerDefaults");
  const settings = controls(f["x-herdr"]);
  const staff = workers(source, f, repository);
  const blueprint = graph(source, f, staff);
  const scorer = taskScorer(source, f.scorerDefaults);
  const benchmarks = suites(
    source,
    repository,
    blueprint.stages[buildIndex(blueprint.stages)]!,
  );
  const files = [...source.files.keys()]
    .sort()
    .map((path) => ({ path, digest: hash(source.files.get(path)!) }));
  const sourceDigest = hash(canonical(files));
  const manifest = {
    upstream,
    adapters: workflowAdapters(blueprint.stages.length),
    sourceDigest,
    files,
    name: f.name,
    repository,
    settings,
    workers: staff,
    blueprint,
    scorerDefaults: f.scorerDefaults ?? {},
    scorer,
    ...(benchmarks.length ? { benchmarks } : {}),
  };
  return { source, manifest, revision: hash(canonical(manifest)) };
}
export type Manifest = ReturnType<typeof resolveFactory>["manifest"];
