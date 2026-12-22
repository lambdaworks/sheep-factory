import { execFileSync } from "node:child_process";
import { readObject } from "../storage/artifacts.ts";
import { requireState } from "../delivery/git.ts";
import { ready, showFactory } from "../factory/revisions.ts";
import { mapping, markdown } from "../factory/source.ts";
import type { Manifest } from "../factory/resolve.ts";
import { canonical, buildIndex } from "../factory/profile.ts";
import { digestOf } from "../improve/replay.ts";
import { CommandError } from "../contract.ts";
import { type Store } from "../storage/store.ts";
import type { Suite } from "./suite.ts";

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
  const patch = change(store, a, b);
  const suite = a.benchmarks?.find((s) => s.id === suiteId);
  requireState(suite, "Choose a benchmark suite in the baseline revision.");
  const builders = {
    baseline: builder(store, a),
    candidate: builder(store, b),
  };
  requireState(
    builders.baseline.instructions !== builders.candidate.instructions,
    "Change the effective builder instructions.",
  );
  const program = file(store, a, suite.builder);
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
  const draft = {
    title: "Compare " + patch.path + " on " + suite.name,
    expectedEffect: suite.config.protocol
      ? "Increase the share of passing tasks by at least " +
        suite.config.protocol.minGain * 100 +
        " percentage points."
      : "Measure the change in acceptance.",
    costRisk: "Local CPU time only. No model requests.",
    generation: baseline === activeRevision ? generation : null,
    suite: suiteId,
    name: suite.name,
    baseline,
    candidate,
    undo: baseline,
    patch,
    environment: {
      platform: process.platform,
      arch: process.arch,
      node: process.version,
      adapter: "offline-node-v1",
      builderDigest: digestOf(program),
      judge: "node-test-tap-v1",
      configuredHarness: builders.baseline.harness,
    },
    limits: suite.config,
    tasks,
    order: schedule(
      tasks.map((t) => t.id),
      suite.config.repetitions,
    ),
  };
  return { suite, program, builders, sources, draft };
}
export type Prepared = ReturnType<typeof prepare>;
export type Plan = Prepared["draft"] & { discoveryIds: string[] };
