import { routeIssues } from "./route-validation.ts";
import { automationIssues, type Trigger } from "./automation.ts";
import { githubIssue } from "./github-events.ts";
import { resourceSchema, type SchemaName } from "./resources.ts";
import {
  FactoryError,
  type Source,
  invalid,
  mapping,
  markdown,
  rootFile,
  unsupported,
  upstream,
  validateSchema,
} from "./source.ts";

export type Diagnostic = {
  file: string;
  field: string;
  code: "invalid" | "unresolved" | "unsupported" | "warning";
  severity: "error" | "warning";
  message: string;
};

type Repo = {
  owner: string;
  name: string;
  codeForge?: string;
  deferred?: boolean;
};
export type Harness = {
  type?: string | null;
  model?: string | null;
  reasoningLevel?: string | null;
  auth?: unknown;
};
export type Permissions = {
  networkPolicy?: unknown;
  runner?: string | null;
  secrets?: string[];
  hooks?: {
    repository?: Repo;
    path: string;
    format: string;
    strict?: boolean;
    allowDeferred?: boolean;
    onAsk?: "deny" | "fail_run";
  }[];
  mcpServers?: Record<string, unknown>;
};
export type Worker = Permissions & {
  model?: string | null;
  harness?: Harness;
  workerRole?: string | null;
  spawnableBy?: string[];
  extends?: unknown;
  requiredRepos?: Repo[];
};
export type Edge = string | { stage: string; when: string }[];
type Scope = {
  worker: string;
  start: { to: Edge };
  stages: Record<string, Stage>;
  extends?: unknown;
};
export type Stage = {
  worker: string;
  prompt: string | { file: string };
  inputs?: string;
  outputs?: string;
  to: Edge;
  gates?: Record<string, { when?: string; prompt: string; outputs: string }>;
  extends?: unknown;
  start?: { to: Edge };
  stages?: Record<string, Stage>;
};
export type Factory = Permissions & {
  name: string;
  repositories: Repo[];
  codeForges?: string[];
  workerDefaults?: Worker;
  agentDefaults?: Worker;
  extends?: unknown;
  scorerDefaults?: Worker;
  integrations?: unknown;
  cloudProviders?: unknown;
  blueprint?: Scope;
  "x-herdr"?: unknown;
};
type Label = { value: string; score: number; description?: string };
export type Scorer = Permissions & {
  name: string;
  scopeMode?: string;
  workers?: string[];
  stages?: string[];
  passingScore: number;
  samplingRate?: number;
  labels: Label[];
  model?: string;
};
type Resource = Worker & {
  name?: string;
  worker?: string;
  stage?: string;
  workers?: string[];
  stages?: string[];
  deliveryIdHeader?: string;
  authMode?: string;
  signatureScheme?: string;
  secretName?: string;
  triggers?: Trigger[];
  enabled?: boolean;
  displayName?: string | null;
  labels?: Label[];
  passingScore?: number;
  tasks?: string[];
  configurations?: { name: string; workers?: { worker: string }[] }[];
  source?: string | { codeForge?: string };
  "x-herdr"?: unknown;
};
type Document = {
  file: string;
  kind: SchemaName;
  data: Resource;
  body: string;
};
const roots = new Set([
  "imports",
  "workers",
  "stages",
  "skills",
  "runners",
  "automations",
  "webhooks",
  "scorers",
  "benchmarks",
  "routers",
  "settings",
]);

export function discover(source: Source) {
  source.read(rootFile);
  discoverResources(source);
}

export function discoverResources(source: Source) {
  let count = 0;
  function visit(dir: string, depth: number) {
    if (depth > 32)
      unsupported(dir, "/", "Use a shallower resource directory.");
    for (const name of source.entries(dir)) {
      const path = dir ? dir + "/" + name : name;
      if (!dir && name.toLowerCase() === "factory.yml")
        invalid(name, "/", "Keep a single factory.yaml.");
      if (
        !dir &&
        !roots.has(name) &&
        name !== "warp-factory-component-exports.yaml"
      )
        continue;
      if (++count > 4096)
        unsupported(path, "/", "Use at most 4096 resource entries.");
      const skill = /^(?:workers\/(?:@[^/]+\/)?[^/]+\/)?skills\//.test(path);
      if (source.directory(path)) {
        if (resourceSchema(path))
          invalid(path, "/", "Use a file at this resource path.");
        if (
          skill ||
          depth === 0 ||
          (depth <= 3 &&
            /^(workers|automations|scorers|benchmarks|runners|routers|stages)\//.test(
              path,
            ))
        )
          visit(path, depth + 1);
      } else if (!dir && roots.has(name)) {
        invalid(path, "/", "Use a directory for this resource.");
      } else if (
        resourceSchema(path) ||
        skill ||
        /^stages\/.+\.md$/.test(path) ||
        /^routers\/@[^/]+\/[^/]+\.yaml$/.test(path) ||
        /^benchmarks\/[^/]+\/builder\.mjs$/.test(path)
      ) {
        source.capture(path);
      } else if (/\.(ya?ml|md)$/i.test(name) && !/^(\.|readme\.)/i.test(name)) {
        source.skipped.push(path);
      }
    }
  }
  visit("", 0);
}

const layouts: Record<string, string> = {
  imports: "imports/<alias>.yaml",
  workers: "workers/<name>/worker.md",
  stages: "stages/<name>.md",
  runners: "runners/<name>.yaml",
  automations: "automations/<name>/automation.md",
  webhooks: "webhooks/<name>.yaml",
  scorers: "scorers/<name>/scorer.md",
  benchmarks: "benchmarks/<suite>/suite.yaml or tasks/<task>.yaml",
  routers: "routers/@<alias>/<name>.yaml",
  settings: "settings/<name>.yaml",
};

export function skippedIssues(source: Source): Diagnostic[] {
  return source.skipped
    .filter((file) => !source.files.has(file))
    .map((file) => ({
      file,
      field: "/",
      code: "warning",
      severity: "warning",
      message:
        "This file is not read as a definition. Use " +
        layouts[file.split("/")[0]!] +
        ".",
    }));
}

function componentName(file: string) {
  const parts = file.split("/").slice(1, -1);
  return parts.length === 1 ? parts[0]! : parts.join("/").replace(/^@/, "");
}

export function parseFactory(source: Source) {
  const root = mapping(rootFile, source.read(rootFile));
  if (
    root.schemaVersion !== undefined &&
    root.schemaVersion !== upstream.version
  )
    unsupported(rootFile, "/schemaVersion", "Use Open Factory 0.2.0.");
  const factory = validateSchema<Factory>(rootFile, "factory", root);
  const documents = new Map<string, Document>();
  for (const file of source.files.keys()) {
    if (
      /^(?:workers\/(?:@[^/]+\/)?[^/]+\/)?skills\/[^/]+\/SKILL\.md$/.test(file)
    ) {
      const { meta } = markdown(file, source.read(file));
      if (meta.name !== file.split("/").at(-2))
        invalid(file, "/name", "Match the skill name to its directory.");
    }
    const kind = resourceSchema(file);
    if (!kind || kind === "factory") continue;
    const text = source.read(file);
    const { meta, body } = file.endsWith(".md")
      ? markdown(file, text, true)
      : { meta: mapping(file, text), body: "" };
    if (kind === "automation") {
      const problem = automationIssues(meta)[0];
      if (problem) invalid(file, problem.field, problem.message);
    }
    const data = validateSchema<Resource>(file, kind, meta);
    if ((kind === "scorer" || kind === "worker") && !body && !data.extends)
      invalid(file, "/body", "Provide nonempty Markdown instructions.");
    documents.set(file, { file, kind, data, body });
  }
  return { factory, documents, source };
}
type Parsed = ReturnType<typeof parseFactory>;
export function inheritHarness(defaults: Worker, w: Worker) {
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
  return { harness: h, override, inherit };
}

export function resolveReferences(
  { factory, documents, source }: Parsed,
  expanded = false,
) {
  const diagnostics: Diagnostic[] = [];
  const report = (
    file: string,
    field: string,
    code: Diagnostic["code"],
    message: string,
  ) => {
    diagnostics.push({
      file,
      field,
      code,
      severity: code === "warning" ? "warning" : "error",
      message,
    });
  };
  const missing = (file: string, field: string) =>
    report(
      file,
      field,
      "unresolved",
      "Shared components must resolve before execution. Check the selected exports. Warp-hosted components are unavailable.",
    );
  const defaults = factory.workerDefaults ?? factory.agentDefaults ?? {};
  if (factory.agentDefaults)
    report(
      rootFile,
      "/agentDefaults",
      "warning",
      "agentDefaults is deprecated. Use workerDefaults.",
    );
  if (factory.extends) missing(rootFile, "/extends");
  const workers = new Map<string, Document>();
  const runners = new Set<string>(),
    imports = new Set<string>(),
    scorers = new Set<string>(),
    suites = new Set<string>();
  for (const document of documents.values()) {
    const { file, kind, data } = document;
    const id = file
      .slice(file.indexOf("/") + 1)
      .replace(/\.ya?ml$/, "")
      .replace(/^@/, "");
    if (kind === "import") {
      if (
        /[\s@:*?\[\]]/.test(id) ||
        ["warp", "team", ".", ".."].includes(id) ||
        imports.has(id)
      )
        invalid(
          file,
          "/",
          "Choose a unique, space-free import alias other than warp or team.",
        );
      imports.add(id);
      if (
        (factory.codeForges?.length ?? 0) > 1 &&
        !(typeof data.source === "string"
          ? data.source.includes(":")
          : data.source?.codeForge)
      )
        invalid(file, "/source", "Specify the source forge.");
      if (!expanded) missing(file, "/source");
    }
    if (data.extends) missing(file, "/extends");
    if (
      !expanded &&
      /^(workers|scorers|runners|automations)\/@[^/]+\//.test(file)
    ) {
      missing(file, "/");
      continue;
    }
    if (kind === "worker") {
      const name = componentName(file);
      if (workers.has(name)) invalid(file, "/", "Choose a unique worker name.");
      workers.set(name, document);
    }
    if (kind === "runner") {
      if (runners.has(id)) invalid(file, "/", "Choose a unique runner name.");
      runners.add(id);
    }
    if (kind === "scorer" || kind === "benchmark-suite") {
      const names = kind === "scorer" ? scorers : suites;
      const name = data.name!.trim();
      if (names.has(name)) invalid(file, "/name", "Choose a unique name.");
      names.add(name);
    }
  }
  for (const file of source.files.keys())
    if (file.startsWith("routers/")) missing(file, "/");
  const shared = (name: string) => name.includes("/");
  function worker(file: string, field: string, name: string) {
    if (shared(name) && !expanded) missing(file, field);
    else if (!workers.has(name))
      invalid(file, field, "Reference an existing worker.");
  }
  const forges = factory.codeForges ?? [];
  const repositories = factory.repositories.map((r, i) => {
    if (
      (forges.length > 1 && !r.codeForge) ||
      (r.codeForge && forges.length && !forges.includes(r.codeForge))
    )
      invalid(
        rootFile,
        "/repositories/" + i + "/codeForge",
        "Use the declared forge.",
      );
    return { ...r, codeForge: r.codeForge ?? forges[0] };
  });
  function repository(file: string, field: string, ref: Repo) {
    if (
      repositories.filter(
        (r) =>
          r.name === ref.name &&
          r.owner === ref.owner &&
          (!ref.codeForge || ref.codeForge === r.codeForge),
      ).length !== 1
    )
      invalid(file, field, "Reference one declared repository and forge.");
  }
  function references(file: string, p: Worker, base = "") {
    if (p.runner && !runners.has(p.runner)) {
      if (shared(p.runner)) missing(file, base + "/runner");
      else invalid(file, base + "/runner", "Reference an existing runner.");
    }
    if (
      p.model?.startsWith("router:") ||
      p.harness?.model?.startsWith("router:")
    )
      missing(file, base + (p.model ? "/model" : "/harness/model"));
    p.requiredRepos?.forEach((ref, i) =>
      repository(file, base + "/requiredRepos/" + i, ref),
    );
    p.hooks?.forEach((hook, i) => {
      const at = base + "/hooks/" + i;
      if (hook.repository) {
        repository(file, at + "/repository", hook.repository);
        if (
          /^(\/|[a-z]:)/i.test(hook.path) ||
          hook.path.includes("\\") ||
          hook.path.split("/").includes("..")
        )
          invalid(
            file,
            at + "/path",
            "Use a relative path inside the attached repository.",
          );
      } else if (!/^(\/|[a-z]:[\\/])/i.test(hook.path))
        invalid(
          file,
          at + "/path",
          "Use an absolute hook path or specify a repository.",
        );
    });
  }
  references(rootFile, factory);
  references(
    rootFile,
    defaults,
    factory.agentDefaults ? "/agentDefaults" : "/workerDefaults",
  );
  if (factory.scorerDefaults)
    references(rootFile, factory.scorerDefaults, "/scorerDefaults");
  const foremen = [...workers].filter(
    ([, w]) => w.data.workerRole === "foreman",
  );
  const inherited =
    !expanded &&
    !!(
      imports.size ||
      factory.extends ||
      [...workers.values()].some((w) => w.data.extends)
    );
  if (foremen.length > 1 || (!inherited && !foremen.length))
    invalid(
      rootFile,
      "/blueprint/worker",
      "Declare exactly one local foreman.",
    );
  const harnesses = new Map<string, ReturnType<typeof inheritHarness>>();
  for (const { file, data: w } of workers.values()) {
    const effective = inheritHarness(defaults, w);
    harnesses.set(file, effective);
    if (factory.blueprint && w.spawnableBy !== undefined)
      invalid(
        file,
        "/spawnableBy",
        "Remove spawnableBy when using a blueprint.",
      );
    w.spawnableBy?.forEach((name, i) =>
      worker(file, "/spawnableBy/" + i, name),
    );
    if (!factory.extends && !w.extends && effective.harness.model == null)
      invalid(
        file,
        "/model",
        "Supply a model or harness here or in worker defaults.",
      );
  }

  const stages = new Set<string>(),
    prompts = new Map<string, string>();
  let importedScope = false;
  function scope(b: Scope, at: string, parents: string[]) {
    if (b.extends) {
      missing(rootFile, at + "/extends");
      importedScope = true;
      return;
    }
    worker(rootFile, at + "/worker", b.worker);
    if (
      !parents.length &&
      (expanded || !shared(b.worker)) &&
      workers.get(b.worker)?.data.workerRole !== "foreman" &&
      !workers.get(b.worker)?.data.extends
    )
      invalid(rootFile, at + "/worker", "Set the root worker to the foreman.");
    for (const [name, s] of Object.entries(b.stages)) {
      const field = at + "/stages/" + name;
      stages.add(name);
      if (s.extends) {
        missing(rootFile, field + "/extends");
        importedScope = true;
        continue;
      }
      worker(rootFile, field + "/worker", s.worker);
      if (s.stages)
        scope({ start: s.start!, worker: s.worker, stages: s.stages }, field, [
          ...parents,
          b.worker,
        ]);
      else {
        const prompt =
          typeof s.prompt === "string" ? s.prompt : source.read(s.prompt.file);
        if (!prompt.trim())
          invalid(
            rootFile,
            field + "/prompt",
            "Provide nonempty instructions.",
          );
        prompts.set(name, prompt);
      }
    }
  }
  const issue = routeIssues(factory.blueprint)[0];
  if (issue) invalid(rootFile, issue.field, issue.message);
  if (factory.blueprint) scope(factory.blueprint, "/blueprint", []);
  function stage(file: string, field: string, name: string) {
    if (!stages.has(name) && !importedScope)
      invalid(file, field, "Reference an existing blueprint stage.");
  }
  const automations = [];
  const receiver = [...documents.values()].some(githubSource);
  for (const { file, kind, data, body } of documents.values()) {
    references(file, data);
    if (kind === "automation" || kind === "benchmark-suite") {
      if (data.worker) worker(file, "/worker", data.worker);
      if (data.stage) stage(file, "/stage", data.stage);
    }
    if (kind === "webhook" && data.deliveryIdHeader) {
      const header = data.deliveryIdHeader;
      if (
        !/^[!#$%&'*+.^_`|~0-9a-z-]+$/i.test(header) ||
        /^(authorization|cookie|set-cookie|proxy-authorization|x-api-key)$/i.test(
          header,
        )
      )
        invalid(
          file,
          "/deliveryIdHeader",
          "Use a non-credential HTTP header for delivery identity.",
        );
    }
    if (kind === "automation") {
      if (data.extends || !data.triggers) continue;
      const name = componentName(file);
      const target = data.stage ? undefined : (data.worker ?? foremen[0]?.[0]);
      const w = target ? workers.get(target) : undefined;
      const spec = w?.data;
      const base = w ? harnesses.get(w.file)?.harness : undefined;
      const effective = base
        ? inheritHarness({ harness: base }, data).harness
        : undefined;
      if (effective && effective.model == null)
        invalid(
          file,
          "/harness/model",
          "Specify a model when switching harness type.",
        );
      const required = new Set(
        [
          ...(spec?.requiredRepos ?? defaults.requiredRepos ?? []),
          ...(data.requiredRepos ?? []),
        ].map(
          (ref) =>
            repositories.find(
              (r) =>
                r.owner === ref.owner &&
                r.name === ref.name &&
                (!ref.codeForge || r.codeForge === ref.codeForge),
            )!,
        ),
      );
      automations.push({
        name,
        file,
        displayName: data.displayName ?? name,
        enabled: data.enabled ?? true,
        prompt: body,
        triggers: data.triggers,
        ...(data.stage
          ? { stage: data.stage }
          : {
              worker: target,
              harness: effective,
              runner: data.runner ?? spec?.runner ?? defaults.runner,
              secrets: data.secrets ?? spec?.secrets ?? defaults.secrets,
              mcpServers:
                data.mcpServers ?? spec?.mcpServers ?? defaults.mcpServers,
              requiredRepos: [...required],
            }),
      });
      for (const [i, t] of data.triggers.entries()) {
        if (receiver && t.provider === "github") {
          const problem = githubIssue(t.event, t.filter ?? {});
          if (problem)
            report(file, "/triggers/" + i + "/event", "warning", problem);
        } else if (t.provider !== "schedule" && t.provider !== "custom")
          report(
            file,
            "/triggers/" + i + "/provider",
            "warning",
            "This Mac cannot run " +
              t.provider +
              " events. The trigger and filters are preserved.",
          );
      }
    } else if (kind === "scorer") {
      data.workers?.forEach((name, i) => worker(file, "/workers/" + i, name));
      data.stages?.forEach((name, i) => stage(file, "/stages/" + i, name));
      const labels = data.labels,
        score = data.passingScore;
      if (
        labels &&
        (labels.some((l) => !l.value.trim()) ||
          new Set(labels.map((l) => l.value.trim())).size !== labels.length ||
          (score != null &&
            (!labels.some((l) => l.score >= score) ||
              !labels.some((l) => l.score < score))))
      )
        invalid(
          file,
          "/labels",
          "Use distinct labels above or at the passing score and below it.",
        );
    } else if (kind === "benchmark-suite") {
      const dir = file.slice(0, -"suite.yaml".length);
      const tasks = data.tasks ?? [];
      const files = [...documents.keys()].filter((f) =>
        f.startsWith(dir + "tasks/"),
      );
      if (
        files.length !== tasks.length ||
        tasks.some(
          (t) =>
            t.includes("/") || !documents.has(dir + "tasks/" + t + ".yaml"),
        )
      )
        invalid(file, "/tasks", "List every task file exactly once.");
      const names = new Set<string>();
      data.configurations?.forEach((config, i) => {
        if (names.has(config.name))
          invalid(
            file,
            "/configurations/" + i + "/name",
            "Choose a unique configuration name.",
          );
        names.add(config.name);
        config.workers?.forEach((w, j) =>
          worker(
            file,
            "/configurations/" + i + "/workers/" + j + "/worker",
            w.worker,
          ),
        );
      });
    } else if (
      kind === "benchmark-task" &&
      !documents.has(file.split("/tasks/")[0] + "/suite.yaml")
    )
      invalid(file, "/", "Provide the parent benchmark suite.");
  }
  return {
    source,
    documents,
    workers,
    harnesses,
    automations,
    prompts,
    stages,
    diagnostics,
    factory: { ...factory, workerDefaults: defaults, repositories },
  };
}
export type ResolvedFactory = ReturnType<typeof resolveReferences>;

function githubSource({ kind, data }: Document) {
  return (
    kind === "webhook" &&
    data.authMode === "signature" &&
    data.signatureScheme === "github"
  );
}

export function webhookSources(tree: ResolvedFactory) {
  return [...tree.documents.values()]
    .filter(githubSource)
    .map(({ file, data }) => ({
      name: file.slice("webhooks/".length, -".yaml".length),
      secretName: data.secretName!,
      enabled: data.enabled !== false,
      ...(data.deliveryIdHeader
        ? { deliveryIdHeader: data.deliveryIdHeader }
        : {}),
    }));
}

export function capabilityIssues(tree: ResolvedFactory) {
  const issues: Diagnostic[] = [];
  function report(
    file: string,
    field: string,
    code: "unsupported",
    message: string,
  ) {
    issues.push({ file, field, code, severity: "error", message });
  }
  for (const document of tree.documents.values()) {
    const { file, kind, data } = document;
    if (kind === "webhook" && !githubSource(document))
      report(
        file,
        "/",
        "unsupported",
        "Only GitHub signatures are supported. Use authMode: signature and signatureScheme: github.",
      );
    if (kind === "benchmark-suite" && data["x-herdr"] === undefined)
      report(
        file,
        "/",
        "unsupported",
        "Local benchmark execution requires a frozen builder and trial limits.",
      );
  }
  return issues;
}

export function blocking(diagnostics: Diagnostic[]) {
  return (
    diagnostics.find((d) => d.code === "invalid") ??
    diagnostics.find((d) => d.code === "unresolved") ??
    diagnostics.find((d) => d.severity === "error")
  );
}

export function fail(issue: Diagnostic): never {
  throw new FactoryError(issue.file, issue.field, issue.message, issue.code);
}
