import { supported, levels, names, validModel } from "./harness.ts";
import { expand } from "./components.ts";
import type { Access, Components } from "./shared-source.ts";
import { executionRequirements } from "./requirements.ts";
import { graph } from "./blueprint.ts";
import { suites } from "../benchmark/suite.ts";
import { resolveScorers } from "./scorers.ts";
import {
  checkRegistry,
  workflowAdapters,
  buildIndex,
  canonical,
} from "./profile.ts";
import { hash } from "../digest.ts";
import { entryProblem, type McpEntry, serverMap } from "../mcp/entry.ts";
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
  skippedIssues,
  webhookSources,
  type Harness,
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
  if (!worker && p.secrets?.length)
    unsupported(file, path + "/secrets", "Secret provisioning is unavailable.");
  if (!worker && p.mcpServers && Object.keys(p.mcpServers).length)
    unsupported(
      file,
      path + "/mcpServers",
      path
        ? "MCP servers are available to workers only."
        : "Declare MCP servers in workerDefaults or worker.md.",
    );
}

function mcp(
  file: string,
  path: string,
  servers: Record<string, unknown> | undefined,
  secrets: string[],
  secretsAt: [string, string],
) {
  const entries = Object.entries(servers ?? {}) as [string, McpEntry][];
  for (const [name, entry] of entries) {
    const problem = entryProblem(entry, secrets, name);
    if (problem)
      unsupported(file, path + "/" + name + problem.path, problem.message);
  }
  const used = new Set<string>();
  for (const [, entry] of entries) {
    if (entry.url) {
      const auth = entry["x-herdr-auth"];
      if (auth) used.add(auth.secret);
    } else for (const s of secrets) used.add(s);
  }
  const unused = secrets.find((s) => !used.has(s));
  if (unused)
    unsupported(
      ...secretsAt,
      "Secrets reach MCP servers only. Use " +
        unused +
        " in a command server or in x-herdr-auth.",
    );
  return serverMap(servers as Record<string, McpEntry>, secrets);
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
  if (!supported(h.type))
    return unsupported(
      ...location("type"),
      "Choose Codex, Claude Code, Pi or OpenCode.",
    );
  if (h.model == null)
    invalid(
      file,
      "/harness/model",
      "Specify a model when switching harness type.",
    );
  if (!validModel(h.type, h.model))
    invalid(
      ...location("model"),
      "Name a model supported by the selected harness.",
    );
  if (h.auth != null)
    unsupported(
      ...location("auth"),
      "Explicit credential selection is unavailable.",
    );
  if (h.reasoningLevel && !levels[h.type].includes(h.reasoningLevel))
    unsupported(
      ...location("reasoningLevel"),
      "Choose a supported " + names[h.type] + " reasoning level.",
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
    const defaultsAt = f.agentDefaults ? "/agentDefaults" : "/workerDefaults";
    checkPermissions(
      rootFile,
      {
        secrets: w.secrets === undefined ? defaults.secrets : [],
        mcpServers: w.mcpServers === undefined ? defaults.mcpServers : {},
      },
      defaultsAt,
      true,
    );
    checkPermissions(file, w, "", true);
    const secrets = w.secrets ?? defaults.secrets ?? [];
    const servers = mcp(
      w.mcpServers === undefined ? rootFile : file,
      w.mcpServers === undefined ? defaultsAt + "/mcpServers" : "/mcpServers",
      w.mcpServers ?? defaults.mcpServers,
      secrets,
      w.secrets === undefined
        ? [rootFile, defaultsAt + "/secrets"]
        : [file, "/secrets"],
    );
    const local = skills(source, file.slice(0, -"worker.md".length) + "skills");
    return [
      name,
      {
        role: w.workerRole ?? "custom",
        file,
        body,
        harness: harness(file, tree),
        skills: { ...shared, ...local },
        ...(servers.length ? { mcp: servers } : {}),
      },
    ] as const;
  });
  return Object.fromEntries(resolved);
}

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
  const scoring = resolveScorers(tree, blueprint.stages, checkPermissions);
  const build = blueprint.stages[buildIndex(blueprint.stages)]!;
  const benchmarks = suites(source, repository, {
    name: build.name,
    worker: build.worker,
    harness: staff[build.worker]!.harness,
  });

  const execution = executionRequirements(tree);
  const webhooks = webhookSources(tree);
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
      Object.values(staff).some((w) => "mcp" in w),
      Object.values(staff).map((w) => w.harness.type),
    ),
    ...(tree.diagnostics.length ? { diagnostics: tree.diagnostics } : {}),
    name: f.name,
    repository,
    settings,
    workers: staff,
    ...(tree.automations.length ? { automations: tree.automations } : {}),
    ...(webhooks.length ? { webhooks } : {}),
    blueprint,
    scorerDefaults: f.scorerDefaults ?? {},
    ...scoring,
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

export function compatibility(manifest: SnapshotManifest, source?: Source) {
  const diagnostics = [
    ...(manifest.diagnostics ?? []),
    ...(source ? skippedIssues(source) : []),
  ];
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
