import { requireExecution } from "../delivery/policy.ts";
import { resolveEntry } from "./entry.ts";
import { assertCheckout } from "../projects/identity.ts";
import { capacity } from "../projects/registry.ts";
import { evaluator } from "../quality/score.ts";
import { execFileSync } from "node:child_process";
import { lstatSync, mkdtempSync, realpathSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { CommandError, id } from "../contract.ts";
import { type Store } from "../storage/store.ts";
import { transaction } from "../storage/database.ts";
import { canonical } from "../factory/profile.ts";
import { active, ready, showFactory } from "../factory/revisions.ts";
import { draftRevision, requireFollowed } from "../factory/follow.ts";
import { git, requireState } from "./git.ts";
import { probe, sessionSupport } from "./isolation.ts";
import { demoTask } from "./demo.ts";
import { load, save, type Run } from "./records.ts";
import type { CodexAdapter } from "./codex.ts";
import type { Task } from "./protocol.ts";

export function checkLinuxRunnerDirectories(
  store: Pick<Store, "projectRoot" | "root">,
) {
  const uid = process.getuid?.();
  for (const [path, forbidden] of [
    [store.projectRoot, 0o022],
    [store.root, 0o077],
  ] as const) {
    const leaf = lstatSync(path, { throwIfNoEntry: false });
    requireState(
      leaf?.isDirectory() && leaf.uid === uid && (leaf.mode & forbidden) === 0,
      "Use a service-owned checkout and a private Factory state directory.",
    );
    for (let parent = dirname(path); ; parent = dirname(parent)) {
      const entry = lstatSync(parent, { throwIfNoEntry: false });
      requireState(
        entry?.isDirectory() &&
          (entry.uid === uid || entry.uid === 0) &&
          ((entry.mode & 0o022) === 0 || (entry.mode & 0o1000) !== 0),
        "Use trusted parent directories for the checkout and Factory state.",
      );
      if (dirname(parent) === parent) break;
    }
  }
}

export function checkDescription(store: Store, task: Task) {
  requireState(
    task &&
      typeof task.task === "string" &&
      task.task.trim() &&
      typeof task.acceptance === "string" &&
      task.acceptance.trim(),
    "Provide a task and acceptance criteria.",
  );
  requireState(
    Number.isInteger(task.seconds) && task.seconds >= 1 && task.seconds <= 300,
    "Set a per-stage budget of 1 to 300 seconds.",
  );
  if (task.bugId !== undefined) id(task.bugId);
  requireState(
    Object.keys(task).every((k) =>
      ["task", "acceptance", "seconds", "bugId"].includes(k),
    ) && Buffer.byteLength(JSON.stringify(task)) < 65536,
    "Use task, acceptance, seconds and an optional bugId within 64 KiB.",
  );
  const root = store.projectRoot;
  if (process.platform === "linux") checkLinuxRunnerDirectories(store);
  else
    requireState(
      [root, store.root].every((path) =>
        /^\/(Users|private|Volumes)\//.test(path),
      ),
      "Use private macOS project and storage directories covered by the sandbox.",
    );
  requireState(
    !store.root.startsWith(root + "/") && store.root !== root,
    "Keep factory storage outside the target repository.",
  );
}

export function checkPlan(store: Store, digest?: string) {
  const factory = showFactory(store, digest);
  const { manifest, revision } = factory;
  requireState(
    manifest.settings.checks.length === 1 &&
      manifest.settings.checks[0]?.id === "node-test",
    "A trusted node-test plan is required.",
  );
  requireState(
    ready(store, revision),
    "Pinned checks or adapters are unavailable.",
  );
  assertCheckout(store);
  return factory;
}

export function checkSessions(
  manifest: ReturnType<typeof checkPlan>["manifest"],
  binary?: string,
) {
  if (binary && manifest.blueprint.plan)
    requireState(
      sessionSupport(binary),
      "This Codex adapter cannot confirm and resume worker sessions. Update Codex or choose a compatible machine. No work started.",
    );
}

export function worktreeName(task: string) {
  const words = task
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
  let name = "";
  for (const word of words) {
    const next = name ? name + "-" + word : word;
    if (next.length > 40) break;
    name = next;
  }
  return name || words[0]?.slice(0, 40) || "run";
}

export function checkTree(root: string, base: string) {
  const special = execFileSync(
    "/usr/bin/git",
    [
      "-c",
      "core.hooksPath=/dev/null",
      "ls-tree",
      "-r",
      "-z",
      "--full-tree",
      base,
    ],
    {
      cwd: root,
      encoding: "utf8",
      timeout: 30000,
      maxBuffer: 256 * 1024 * 1024,
    },
  )
    .split("\0")
    .filter((e) => e && !/^100(644|755) /.test(e))
    .map((e) => e.slice(e.indexOf("\t") + 1));
  if (special.length)
    throw new CommandError(
      "invalid",
      "Checks need a tree of regular files. Remove " +
        special.slice(0, 3).join(", ") +
        (special.length > 3 ? " and " + (special.length - 3) + " more" : "") +
        " from commit " +
        base.slice(0, 7) +
        " (git rm --cached), then commit. No work started.",
    );
}

export function checkSlot(store: Store, runId: string) {
  const deliveries = store.db.prepare(
    "SELECT run_id FROM deliveries WHERE project_id=? AND (run_id=? OR state NOT IN ('reported','accepted','discarded','failed','canceled')) ORDER BY (run_id=?) DESC LIMIT 1",
  );
  const existing = deliveries.get(store.projectId, runId, runId);
  requireState(existing?.run_id !== runId, "Delivery ID taken.");
  if (existing)
    throw new CommandError("busy", "Another delivery owns this project.");
  const { used, limit } = capacity(store);
  if (used >= limit)
    throw new CommandError(
      "busy",
      "This machine has reached its delivery limit.",
    );
}

export function create(
  store: Store,
  runId: string,
  task: Task = demoTask,
  adapter?: CodexAdapter,
  submission?: {
    base: string;
    revision: string;
    taskType: string;
    target?: unknown;
    retryOf?: string;
    replaces?: string;
    draft?: boolean;
  },
) {
  id(runId);
  const root = store.projectRoot;
  checkDescription(store, task);
  requireState(
    git(root, "rev-parse", "--show-toplevel") === root,
    "Run from a trusted local Git checkout.",
  );
  const base = git(root, "rev-parse", "HEAD");
  checkTree(root, base);
  let binary = adapter?.binary;
  if (binary) {
    requireState(
      binary.startsWith("/") && statSync(binary).isFile(),
      "Choose an absolute path to Codex.",
    );
    binary = realpathSync(binary);
    requireState(
      !binary.startsWith(root + "/") && !binary.startsWith(store.root + "/"),
      "Use a trusted external Codex executable.",
    );
  }
  requireState(
    probe(binary),
    "Worker isolation or Codex startup unavailable. No stage has started.",
  );
  return transaction(store.db, () => {
    requireFollowed(store);
    const draft = submission?.draft ? draftRevision(store) : undefined;
    const { manifest, generation } = checkPlan(store, draft);
    const revision = active(store).activeRevision!;
    const entry = resolveEntry(store, manifest, submission?.target);
    requireExecution(manifest, root, base, entry);
    if (!entry) checkSessions(manifest, binary);
    if (
      submission &&
      (submission.base !== base ||
        submission.revision !== revision ||
        git(root, "rev-parse", "HEAD") !== base)
    )
      throw new CommandError(
        "stale",
        "The base commit or active revision changed. Review the launch settings again.",
      );
    checkSlot(store, runId);
    if (submission?.replaces) {
      const prior = load(store, submission.replaces);
      requireState(
        prior.state === "discarded" && prior.exhausted,
        "Discard the exhausted run before starting its replacement.",
      );
    }
    let retry;
    if (submission?.retryOf) {
      const previous = load(store, submission.retryOf);
      requireState(
        previous.state === "failed" &&
          previous.revision === (draft ?? revision) &&
          canonical(previous.entry) === canonical(entry) &&
          previous.base === base &&
          previous.adapter === (adapter ? "codex" : "demo") &&
          canonical(previous.task) === canonical(task) &&
          !store.db
            .prepare(
              "SELECT 1 FROM delivery_events WHERE project_id=? AND ((run_id=? AND event='review_completed') OR (version=1 AND json_extract(snapshot,'$.retryOf')=?))",
            )
            .get(store.projectId, previous.runId, previous.runId),
        "Retry only the last failed delivery before its first owner review, on the same base and revision.",
      );
      const built = store.db
        .prepare(
          "SELECT 1 FROM delivery_events WHERE project_id=? AND run_id=? AND event='dispatch_claimed' AND json_extract(snapshot,'$.stage')='build'",
        )
        .get(store.projectId, previous.runId);
      retry = {
        retryOf: previous.runId,
        logicalTask: previous.logicalTask ?? previous.runId,
        priorBuilds: (previous.priorBuilds ?? 0) + Number(!!built),
      };
    }
    const work = join(
      mkdtempSync(join(store.root, "delivery-")),
      worktreeName(task.task),
    );
    git(root, "worktree", "add", "--detach", work, base);
    const run: Run = {
      projectId: store.projectId,
      runId,
      version: 0,
      ...retry,
      ...(submission?.replaces ? { replaces: submission.replaces } : {}),
      root,
      base,
      work,
      workHead: base,
      revision: draft ?? revision,
      ...(draft && draft !== revision ? { draftFactory: true } : {}),
      factoryGeneration: generation,
      task,
      measurement: {
        threshold: manifest.settings.shadowThreshold,
        rate: manifest.settings.shadowSamplingRate ?? 100,
        version: evaluator,
      },
      taskType: submission?.taskType ?? "Bug fix",
      limit: manifest.settings.maxAttempts,
      stage: entry
        ? "analysis"
        : typeof manifest.blueprint.start === "string"
          ? "scope"
          : "route",
      ...(entry
        ? {
            entry,
            analysisIndex: manifest.blueprint.stages.findIndex(
              (s) => s.name === entry.stage,
            ),
          }
        : {}),
      ...(entry || typeof manifest.blueprint.start === "string"
        ? {}
        : { routing: { from: "start", entry: true } }),
      attempt: 1,
      adapter: binary ? "codex" : "demo",
      binary,
      auth: adapter?.auth,
      state: "running",
      evidence: {},
    };
    save(store, run, "queued");
    return run;
  });
}
