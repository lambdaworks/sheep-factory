import { existsSync } from "node:fs";
import { join } from "node:path";
import { CommandError } from "../contract.ts";
import { requireCodex } from "../delivery/codex.ts";
import { safeFailure } from "../delivery/codex-json.ts";
import { git, pathFor, requireState } from "../delivery/git.ts";
import { checkDescription, checkPlan, checkTask } from "../delivery/intake.ts";
import { probe } from "../delivery/isolation.ts";
import type { Task } from "../delivery/protocol.ts";
import { checkTarget } from "../delivery/submit.ts";
import type { Core } from "../runtime/core.ts";
import type { Store } from "../storage/store.ts";
import { preview as previewTimes, type Daily } from "../machine/calendar.ts";
import { checkScheduleId } from "../machine/schedules.ts";
import { checkAvailability, preflight } from "./preflight.ts";

const fallback =
  "Choose Restricted in Advanced settings to select files manually.";
const test = /\.test\.[cm]?js$/i;
const excluded =
  /(^|\/)(\.|node_modules\/|vendor\/|dist\/|build\/|coverage\/)|\.(pem|key|p12|pfx|lock|png|jpe?g|gif|woff2?|zip|pdf)$/i;

function inventory(root: string, base: string, task: Task) {
  let tree: string;
  try {
    tree = git(root, "ls-tree", "-rlz", base);
  } catch {
    throw new CommandError(
      "conflict",
      "Could not list committed files. " + fallback,
    );
  }
  const terms = new Set(
    (task.task + " " + task.acceptance).toLowerCase().match(/[a-z0-9]{3,}/g),
  );
  const tracked = new Set<string>();
  const candidates = [];
  for (const line of tree.split("\0")) {
    if (!line) continue;
    const file = line.slice(line.indexOf("\t") + 1);
    tracked.add(file.toLowerCase());
    const stat = /^100(?:644|755) blob \w+\s+(\d+)\t/.exec(line);
    if (
      !stat ||
      Number(stat[1]) >= 65536 ||
      excluded.test(file) ||
      file.length > 240
    )
      continue;
    const lower = file.toLowerCase();
    let score = /\.[cm]?[jt]sx?$/.test(lower) ? 1 : 0;
    for (const term of terms) if (lower.includes(term)) score += 2;
    candidates.push({ file, score });
  }
  const paths: string[] = [];
  for (const { file } of candidates.sort((a, b) => b.score - a.score)) {
    try {
      pathFor(root, file);
    } catch (error) {
      if (error instanceof CommandError) continue;
      throw error;
    }
    paths.push(file);
    if (paths.length === 300) break;
  }
  requireState(paths.length, "No eligible committed files found. " + fallback);
  return { paths, tracked };
}

export function suggestFiles(
  store: Store,
  core: Core,
  data: Record<string, unknown>,
) {
  const { runId, adapter, base } = checkTarget(store, data);
  const { manifest, generation } = checkPlan(store);
  if (generation !== data.generation)
    throw new CommandError(
      "stale",
      "The factory changed. Review the current revision.",
    );
  const task = data.task as Task;
  checkDescription(store, task);
  requireState(
    adapter === "codex" && Array.isArray(task.files) && !task.files.length,
    "Automatic file selection requires a Codex draft without paths.",
  );
  if (data.daily === null) checkAvailability(store, core, runId);
  else {
    const daily = data.daily as Daily & { key: string };
    requireState(
      daily && typeof daily.key === "string",
      "Enter a schedule ID.",
    );
    checkScheduleId(store, daily.key);
    previewTimes(daily, store.now());
  }
  requireState(core.planFiles, "File planning is unavailable. " + fallback);
  const worker = requireCodex(store, core);
  requireState(
    probe(worker.binary),
    "Check worker isolation and Codex startup.",
  );
  const { paths, tracked } = inventory(store.projectRoot, base, task);
  const { harness } = manifest.workers[manifest.blueprint.stages[0]!.worker]!;
  let answer;
  try {
    answer = core.planFiles(store.root, {
      ...worker,
      seconds: task.seconds,
      model: harness.model,
      reasoning: harness.reasoningLevel,
      task: task.task,
      acceptance: task.acceptance,
      paths,
    }) as { error?: string; proposal?: { files: string[]; reason: string } };
  } catch {
    throw new CommandError(
      "conflict",
      "Could not reach the file planner. " + fallback,
    );
  }
  if (typeof answer?.error === "string" && safeFailure(answer.error))
    throw new CommandError(
      "conflict",
      answer.error === "timeout"
        ? "File planning timed out. " + fallback
        : answer.error,
    );
  const p = answer?.proposal;
  requireState(
    p &&
      Array.isArray(p.files) &&
      p.files.length &&
      typeof p.reason === "string" &&
      p.reason.trim() &&
      p.reason.length <= 1000,
    "No usable file proposal. " + fallback,
  );
  const checked = checkTask(store, { ...task, files: p.files });
  const seen = new Set<string>();
  for (const [index, file] of checked.files.entries()) {
    const key = file.toLowerCase();
    const exists = tracked.has(key);
    requireState(
      file === p.files[index] &&
        !seen.has(key) &&
        !excluded.test(file) &&
        (exists
          ? paths.includes(file) && !test.test(file)
          : !existsSync(join(store.projectRoot, file))),
      "The proposal includes an unavailable or unsafe file. " + fallback,
    );
    seen.add(key);
  }
  requireState(
    checked.files.some((file) => !test.test(file)),
    "No implementation file proposed. " + fallback,
  );
  // Recheck the base, generation, exact paths, schedule and capacity after inference.
  const preview = preflight(store, core, { ...data, task: checked });
  return {
    ...preview,
    reason: p.reason,
    added: checked.files.filter((f) => !tracked.has(f.toLowerCase())),
  };
}
