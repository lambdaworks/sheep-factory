import { entryOptions, resolveEntry } from "../delivery/entry.ts";
import { requireState } from "../delivery/git.ts";
import { hash } from "../digest.ts";
import { runOverrides } from "../factory/automation.ts";
import { active, showFactory } from "../factory/revisions.ts";
import type { Manifest } from "../factory/resolve.ts";
import { markdown } from "../factory/source.ts";
import { readObject } from "../storage/artifacts.ts";
import type { Store } from "../storage/store.ts";
import type { Task } from "../delivery/protocol.ts";
import type { Spec } from "./schedule-list.ts";
import { cronPreview } from "./cron.ts";

export type AutomationTarget =
  { worker: string } | { stage: string; sourceRun?: string };
export function authorizeTarget(
  store: Store,
  target: AutomationTarget | undefined,
  input: unknown,
  review: string,
) {
  const stage = target && "stage" in target;
  const choice = input as { review?: string; sourceRun?: string } | null;
  requireState(
    (stage ? choice?.review : input) === review,
    "Review the current automation and generation.",
  );
  if (!target) return;
  const selected = stage
    ? { stage: target.stage, sourceRun: choice?.sourceRun }
    : target;
  const entry = resolveEntry(store, showFactory(store).manifest, selected);
  requireState(entry, "Review a valid direct starting point.");
  return entry;
}
export type CronSpec = {
  target?: AutomationTarget;
  automation: string;
  label: string;
  trigger: string;
  cron: string;
  repositoryEnabled: boolean;
  revision: string;
  generation: number;
  adapter: "codex";
  task: Task;
  taskType: string;
};

function delivery(prompt: string, value: unknown) {
  const defaults = {
    taskType: "Automation",
    task: {
      task: prompt,
      acceptance: "Complete the automation prompt and verify the result.",
      seconds: 120,
    },
  };
  if (value === undefined) return defaults;
  const { taskType, acceptance, seconds, bugId, ...other } = (value ??
    {}) as Task & { taskType: string };
  if (
    typeof taskType !== "string" ||
    !taskType.trim() ||
    taskType.length > 64 ||
    typeof acceptance !== "string" ||
    !acceptance.trim() ||
    !Number.isInteger(seconds) ||
    seconds < 1 ||
    seconds > 300 ||
    (bugId !== undefined &&
      (typeof bugId !== "string" || !/^[a-zA-Z0-9_-]{1,64}$/.test(bugId))) ||
    Object.keys(other).length
  )
    return {
      ...defaults,
      issue:
        "Check task type, acceptance criteria and stage budget in x-sheep-task.",
    };
  return {
    taskType,
    task: {
      task: prompt,
      acceptance,
      seconds,
      ...(bugId !== undefined ? { bugId } : {}),
    },
  };
}

// Snapshot polls need only the number of active definitions. Avoid computing
// calendars, opening task files or prefetching private conversion previews.
export function scheduleCounts(store: Store) {
  const { activeRevision: revision, generation } = active(store);
  const row = store.db
    .prepare(
      "SELECT count(*) FILTER(WHERE json_extract(spec,'$.automation') IS NULL) AS local, count(*) FILTER(WHERE enabled=1 AND json_extract(spec,'$.generation')=? AND json_extract(spec,'$.revision')=?) AS enabled FROM schedules WHERE project_id=?",
    )
    .get(generation, revision, store.projectId)!;
  let total = Number(row.local);
  if (revision && hasAutomationFiles(store, revision)) {
    const manifest: Manifest = JSON.parse(
      readObject(store.root, revision).toString("utf8"),
    );
    for (const item of manifest.automations ?? [])
      total += item.triggers.filter(
        (t) =>
          t.provider === "schedule" && t.event === "cron_fired" && t.schedule,
      ).length;
  }
  return { total, enabled: Number(row.enabled) };
}

function hasAutomationFiles(store: Store, revision: string) {
  return store.db
    .prepare(
      "SELECT 1 FROM factory_files WHERE project_id=? AND revision=? AND path GLOB 'automations/*/automation.md' LIMIT 1",
    )
    .get(store.projectId, revision);
}

export function* automationPlans(store: Store) {
  const binding = active(store);
  if (
    !binding.activeRevision ||
    !hasAutomationFiles(store, binding.activeRevision)
  )
    return;
  const { manifest, revision, generation } = showFactory(store);
  const options = entryOptions(manifest);
  for (const a of manifest.automations ?? []) {
    const file = manifest.files.find((f) => f.path === a.file)!;
    const raw = readObject(store.root, file.digest)
      .toString("utf8")
      .replace(/\r\n?/g, "\n");
    const { meta } = markdown(a.file, raw, true);
    const job = delivery(a.prompt, meta["x-sheep-task"]);
    const target: AutomationTarget | undefined =
      "stage" in a
        ? { stage: a.stage }
        : a.worker && a.worker !== options.foreman
          ? { worker: a.worker }
          : undefined;
    const choice =
      target &&
      ("stage" in target
        ? options.stages.find((s) => s.name === target.stage)
        : options.workers.find((w) => w.name === target.worker));
    const problem = !a.enabled
      ? "Disabled in the repository."
      : target && (!choice || choice.issue)
        ? (choice?.issue ?? "Unavailable automation target.")
        : runOverrides.some((key) => key in meta)
          ? "Remove per-run overrides for local delivery."
          : !a.prompt
            ? "Add a run prompt in Automations."
            : Buffer.byteLength(JSON.stringify(job.task)) >= 65536
              ? "The task must fit within 64 KiB."
              : "issue" in job
                ? job.issue
                : undefined;
    yield { a, job, problem, revision, generation, target };
  }
}

// A preview never creates a grant. The stable key deliberately excludes the
// revision so a reauthorization keeps history and cannot replay an instant.
export function automationSchedules(store: Store) {
  const rows: {
    id: string;
    spec: CronSpec;
    next: string[];
    issue?: string;
    review: string;
  }[] = [];
  for (const {
    a,
    job,
    problem,
    revision,
    generation,
    target,
  } of automationPlans(store)) {
    for (const t of a.triggers) {
      if (t.provider !== "schedule" || t.event !== "cron_fired" || !t.schedule)
        continue;
      const trigger = t.schedule.name?.trim() ?? "";
      const id = "cron-" + hash(JSON.stringify([a.name, trigger])).slice(0, 48);
      const saved =
        target && "stage" in target
          ? store.db
              .prepare(
                "SELECT json_extract(spec,'$.target.sourceRun') AS sourceRun FROM schedules WHERE project_id=? AND id=? AND json_extract(spec,'$.generation')=?",
              )
              .get(store.projectId, id, generation)
          : undefined;
      const spec: CronSpec = {
        ...(target
          ? {
              target:
                typeof saved?.sourceRun === "string"
                  ? { ...target, sourceRun: saved.sourceRun }
                  : target,
            }
          : {}),
        automation: a.name,
        label: a.displayName,
        trigger,
        cron: t.schedule.cron,
        repositoryEnabled: a.enabled,
        revision,
        generation,
        adapter: "codex",
        task: job.task,
        taskType: job.taskType,
      };
      const preview = cronPreview(spec.cron, store.now());
      const issue =
        problem ??
        (Object.keys(t.filter ?? {}).length
          ? "Schedule filters are unsupported on this Mac."
          : preview.issue);
      rows.push({
        id,
        spec,
        next: preview.next,
        issue,
        review: hash(JSON.stringify([store.projectId, spec])),
      });
    }
  }
  return rows;
}

export function conversion(id: string, spec: Spec) {
  if (spec.adapter !== "codex")
    return { reason: "Demo and benchmark schedules stay local." };
  if (spec.zone !== "UTC")
    return {
      reason:
        "Keep local wall time. Conversion requires an explicit UTC schedule.",
    };
  if (
    "files" in spec.task ||
    spec.task.task.trim() !== spec.task.task ||
    spec.task.task.includes("\r") ||
    spec.task.task.includes("\0")
  )
    return {
      reason: "Keep local to preserve the original task and restrictions.",
    };
  const [hour, minute] = spec.time.split(":").map(Number);
  const cron = minute + " " + hour + " * * *";
  const { task, ...settings } = spec.task;
  const name = /^[a-z0-9][a-z0-9_-]*$/.test(id)
    ? id
    : "daily-" + hash(id).slice(0, 16);
  const path = "automations/" + name + "/automation.md";
  const content = [
    "---",
    "enabled: true",
    "triggers:",
    "  - provider: schedule",
    "    event: cron_fired",
    '    schedule: {cron: "' + cron + '"}',
    "x-sheep-task: " + JSON.stringify({ taskType: spec.taskType, ...settings }),
    "---",
    "",
    task,
    "",
  ].join("\n");
  return {
    path,
    content,
    review: hash(
      JSON.stringify([spec.revision, spec.generation, path, content]),
    ),
  };
}
