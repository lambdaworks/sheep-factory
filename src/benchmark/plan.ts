import { execFileSync } from "node:child_process";
import { readObject } from "../storage/artifacts.ts";
import { requireState } from "../delivery/git.ts";
import { active, ready, showFactory } from "../factory/revisions.ts";
import { mapping, markdown } from "../factory/source.ts";
import type { Manifest } from "../factory/resolve.ts";
import { canonical, buildIndex } from "../factory/profile.ts";
import { digestOf } from "../improve/replay.ts";
import { CommandError } from "../contract.ts";
import { type Store } from "../storage/store.ts";
import type { Suite } from "./suite.ts";
import { expectation, type Configuration } from "./configurations.ts";

function inputs(cwd: string, task: Suite["tasks"][number]) {
  function git(...args: string[]) {
    try {
      return execFileSync(
        "/usr/bin/git",
        [
          "-c",
          "core.fsmonitor=false",
          "-c",
          "core.hooksPath=/dev/null",
          ...args,
        ],
        {
          cwd,
          env: {
            GIT_ALLOW_PROTOCOL: "",
            GIT_NO_LAZY_FETCH: "1",
            GIT_NO_REPLACE_OBJECTS: "1",
            GIT_CONFIG_NOSYSTEM: "1",
            GIT_CONFIG_GLOBAL: "/dev/null",
            GIT_TERMINAL_PROMPT: "0",
          },
          timeout: 5000,
          maxBuffer: 1024 * 1024,
          stdio: ["ignore", "pipe", "pipe"],
        },
      );
    } catch {
      throw Error("Missing pinned benchmark input.");
    }
  }
  requireState(
    git("cat-file", "-t", task.commit).toString().trim() === "commit",
    "Pin a local Git commit.",
  );
  const lines = git("ls-tree", "-rz", task.commit, "--", ...task.files)
    .toString()
    .split("\0")
    .filter(Boolean);
  const entries = lines.map((line) => {
    const match = /^100(?:644|755) blob ([0-9a-f]{40})\t(.+)$/.exec(line);
    requireState(
      match && task.files.includes(match[2]!),
      "Use regular files from the pinned commit.",
    );
    const bytes = git("cat-file", "blob", match[1]!);
    return [
      match[2]!,
      new TextDecoder("utf8", { fatal: true, ignoreBOM: true }).decode(bytes),
    ] as const;
  });
  requireState(
    entries.length === task.files.length,
    "A pinned module is missing.",
  );
  return Object.fromEntries(entries);
}

function file(store: Store, m: Manifest, path: string) {
  const entry =
    m.components?.effective.find((f) => f.path === path) ??
    m.files.find((f) => f.path === path)!;
  return readObject(store.root, entry.digest).toString("utf8");
}
function builder(store: Store, m: Manifest) {
  const stage = m.blueprint.stages[buildIndex(m.blueprint.stages)]!,
    worker = m.workers[stage.worker]!;
  const skills = Object.values(worker.skills)
    .sort()
    .map((path) => file(store, m, path));
  return {
    instructions: [stage.prompt, worker.body, ...skills].join("\n\n"),
    harness: worker.harness,
  };
}

function change(store: Store, a: Manifest, b: Manifest) {
  const changed = a.files.filter((f, i) => b.files[i]?.digest !== f.digest);
  requireState(
    changed.length === 1 &&
      a.files.length === b.files.length &&
      a.files.every((f, i) => f.path === b.files[i]?.path),
    "Change exactly one existing builder instruction or scoped skill. Freeze judges, tasks and models.",
  );
  const path = changed[0]!.path,
    before = file(store, a, path),
    after = file(store, b, path);
  const stage = a.blueprint.stages[buildIndex(a.blueprint.stages)]!,
    worker = a.workers[stage.worker]!;
  const factory = mapping("factory.yaml", file(store, a, "factory.yaml")) as {
    blueprint: {
      stages: Record<string, { prompt: string | { file: string } }>;
    };
  };
  const prompt = factory.blueprint.stages[stage.name]?.prompt;
  const scoped =
    Object.values(worker.skills).includes(path) &&
    path.startsWith("workers/" + stage.worker + "/skills/");
  if (path === worker.file || scoped) {
    const previous = markdown(path, before.replace(/\r\n?/g, "\n"));
    const next = markdown(path, after.replace(/\r\n?/g, "\n"));
    requireState(
      canonical(previous.meta) === canonical(next.meta) &&
        previous.body !== next.body,
      "Change only the instruction body and keep builder frontmatter frozen.",
    );
  } else {
    requireState(
      prompt &&
        typeof prompt !== "string" &&
        prompt.file === path &&
        path.startsWith("stages/"),
      "Only builder instructions or a scoped skill can change.",
    );
  }
  const fixed = (m: Manifest) => ({
    ...m,
    files: null,
    sourceDigest: null,
    workers: {
      ...m.workers,
      [stage.worker]: { ...m.workers[stage.worker], body: null },
    },
    blueprint: {
      ...m.blueprint,
      stages: m.blueprint.stages.map((s, i) =>
        i === buildIndex(m.blueprint.stages) ? { ...s, prompt: null } : s,
      ),
    },
  });
  requireState(
    canonical(fixed(a)) === canonical(fixed(b)),
    "Keep other stages and evaluation resources frozen.",
  );
  return { path, before, after };
}

export type Arm = "baseline" | "candidate";
export type Slot = { id: string; repeat: number; arm: Arm; ordinal: number };
export function schedule(ids: string[], repetitions: number) {
  const slots: Slot[] = [];
  for (let repeat = 1; repeat <= repetitions; repeat++) {
    for (const [index, id] of ids.entries()) {
      const arms: Arm[] = ["baseline", "candidate"];
      if ((index + repeat) % 2 === 0) arms.reverse();
      for (const arm of arms)
        slots.push({ id, repeat, arm, ordinal: slots.length });
    }
  }
  return slots;
}

type Builder = ReturnType<typeof builder>;

function assemble(
  store: Store,
  m: Manifest,
  suite: Suite,
  builders: Record<Arm, Builder>,
) {
  const program = file(store, m, suite.builder);
  const sources = new Map<string, Record<string, string>>();
  let bytes = 0;
  const tasks = suite.tasks.map((task) => {
    let files;
    try {
      files = inputs(store.projectRoot, task);
    } catch {
      throw new CommandError(
        "conflict",
        "Cannot materialize pinned files for " + task.id + " at " + task.commit,
      );
    }
    bytes += Buffer.byteLength(canonical(files));
    requireState(
      bytes <= 16 * 1024 * 1024,
      "Use a suite with at most 16 MiB of module inputs.",
    );
    sources.set(task.id, files);
    const { id, bugId, prompt, commit, title } = task;
    return {
      id,
      bugId,
      prompt,
      commit,
      title,
      files: task.files,
      inputDigest: digestOf(files),
      judgeDigest: digestOf([
        task.checks,
        task.acceptance,
        task.successCriteria,
      ]),
    };
  });
  const stage = m.blueprint.stages[buildIndex(m.blueprint.stages)]!;
  return {
    suite,
    program,
    builders,
    sources,
    worker: stage.worker,
    frozen: {
      costRisk: "Local CPU time only. No model requests.",
      suite: suite.id,
      name: suite.name,
      environment: {
        platform: process.platform,
        arch: process.arch,
        node: process.version,
        adapter: "offline-node-v1",
        builderDigest: digestOf(program),
        judge,
        configuredHarness: builders.baseline.harness,
      },
      limits: suite.config,
      tasks,
      order: schedule(
        tasks.map((t) => t.id),
        suite.config.repetitions,
      ),
    },
  };
}
export const judge = "node-test-tap-v1";

export function prepare(
  store: Store,
  suiteId: string,
  candidate: string,
  base?: string,
) {
  const {
      manifest: a,
      revision: baseline,
      generation,
      activeRevision,
    } = showFactory(store, base),
    { manifest: b } = showFactory(store, candidate);
  requireState(
    ready(store, baseline) && ready(store, candidate),
    "Verify the pinned factory adapters.",
  );
  requireState(
    !a.execution && !b.execution,
    "Benchmark workers do not support execution requirements.",
  );
  const suite = a.benchmarks?.find((s) => s.id === suiteId);
  requireState(
    !suite?.configurations,
    "This suite compares its named configurations. Use benchmark compare ID " +
      suiteId +
      ".",
  );
  const patch = change(store, a, b);
  requireState(suite, "Choose a benchmark suite in the baseline revision.");
  const builders = {
    baseline: builder(store, a),
    candidate: builder(store, b),
  };
  requireState(
    builders.baseline.instructions !== builders.candidate.instructions,
    "Change the effective builder instructions.",
  );
  const { frozen, ...prepared } = assemble(store, a, suite, builders);
  const draft = {
    ...frozen,
    title: "Compare " + patch.path + " on " + suite.name,
    expectedEffect: suite.config.protocol
      ? "Increase the share of passing tasks by at least " +
        suite.config.protocol.minGain * 100 +
        " percentage points."
      : "Measure the change in acceptance.",
    generation: baseline === activeRevision ? generation : null,
    baseline,
    candidate,
    undo: baseline,
    patch,
  };
  return { ...prepared, draft };
}

export function prepareConfigurations(store: Store, suiteId: string) {
  const { manifest, revision, generation } = showFactory(store);
  requireState(ready(store, revision), "Verify the pinned factory adapters.");
  requireState(
    !manifest.execution,
    "Benchmark workers do not support execution requirements.",
  );
  const suite = manifest.benchmarks?.find((s) => s.id === suiteId);
  requireState(suite, "Choose a benchmark suite in the active revision.");
  requireState(
    suite.configurations,
    "Add two named configurations to this suite, or supply a candidate revision.",
  );
  const [baseline, candidate] = suite.configurations;
  const base = builder(store, manifest);
  const { frozen, ...prepared } = assemble(store, manifest, suite, {
    baseline: { ...base, harness: baseline.harness },
    candidate: { ...base, harness: candidate.harness },
  });
  const configurations: Record<Arm, Configuration> = { baseline, candidate };
  const draft = {
    ...frozen,
    title:
      "Compare " +
      baseline.name +
      " with " +
      candidate.name +
      " on " +
      suite.name,
    expectedEffect: "Measure the change in acceptance between configurations.",
    generation,
    baseline: revision,
    candidate: revision,
    undo: revision,
    worker: prepared.worker,
    configurations,
  };
  return { ...prepared, draft };
}

type RevisionDraft = ReturnType<typeof prepare>["draft"] & {
  configurations?: undefined;
};
type ConfigurationDraft = ReturnType<typeof prepareConfigurations>["draft"] & {
  patch?: undefined;
};
export type Draft = RevisionDraft | ConfigurationDraft;
export type Prepared = Omit<ReturnType<typeof prepare>, "draft"> & {
  draft: Draft;
};
export type Plan = Draft & { discoveryIds: string[] };

function configurationOf(plan: Draft, arm: Arm) {
  const { name, harness } = plan.configurations?.[arm] ?? {
    name: arm,
    harness: plan.environment.configuredHarness,
  };
  return { name, harness, revision: plan[arm] };
}
export function provenance(plan: Draft, worker: string, slot: Slot) {
  const task = plan.tasks.find((t) => t.id === slot.id)!;
  return {
    worker,
    configuration: configurationOf(plan, slot.arm),
    scorer: { name: judge, digest: task.judgeDigest },
  };
}

export function prepareComparison(
  store: Store,
  suite: string,
  candidate?: string,
  base?: string,
): Prepared {
  return candidate === undefined
    ? prepareConfigurations(store, suite)
    : prepare(store, suite, candidate, base);
}

export function previewBenchmark(
  store: Store,
  suiteId: string,
  candidate?: string,
  base?: string,
) {
  const { draft, suite, worker } = prepareComparison(
    store,
    suiteId,
    candidate,
    base,
  );
  const { expectedTrials, maxTrials, ...limits } = expectation(suite);
  return {
    title: draft.title,
    suite: suite.id,
    worker,
    baseline: configurationOf(draft, "baseline"),
    candidate: configurationOf(draft, "candidate"),
    pinned: draft.tasks.map(({ id, commit }) => ({ id, commit })),
    ...limits,
    expectedTrials,
    maxTrials,
    plannedTrials: Math.min(expectedTrials, maxTrials),
    costRisk: draft.costRisk,
  };
}

export function configurationSuites(store: Store) {
  if (!active(store).activeRevision) return [];
  const { manifest, revision } = showFactory(store);
  if (manifest.execution) return [];
  const { stages } = manifest.blueprint;
  return (manifest.benchmarks ?? []).flatMap((suite) =>
    suite.configurations
      ? [
          {
            suite: suite.id,
            name: suite.name,
            revision,
            worker: stages[buildIndex(stages)]!.worker,
            configurations: suite.configurations,
            ...expectation(suite),
          },
        ]
      : [],
  );
}
