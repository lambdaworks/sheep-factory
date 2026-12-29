import { WorkerUnavailable } from "./harnesses.ts";
import { CommandError, id } from "../contract.ts";
import { canonical } from "../factory/profile.ts";
import { active } from "../factory/revisions.ts";
import type { Store } from "../storage/store.ts";
import { withReceipt } from "../storage/receipts.ts";
import { transaction } from "../storage/database.ts";
import type { Core } from "../runtime/core.ts";
import { git, requireState } from "./git.ts";
import { create } from "./intake.ts";

import { demoTask, isDemo } from "./demo.ts";
import type { Task } from "./protocol.ts";
import { register } from "./coordinator.ts";

const fields = [
  "revision",
  "base",
  "runId",
  "expectedVersion",
  "taskType",
  "task",
  "adapter",
];

export function checkTarget(store: Store, data: Record<string, unknown>) {
  const runId = id(data.runId);
  const { taskType, adapter, base, revision } = data;
  requireState(
    data.expectedVersion === 0 &&
      typeof taskType === "string" &&
      taskType.trim() &&
      taskType.length <= 64,
    "Enter a task type.",
  );
  if (
    typeof base !== "string" ||
    typeof revision !== "string" ||
    active(store).activeRevision !== revision ||
    git(store.projectRoot, "rev-parse", "HEAD") !== base
  )
    throw new CommandError(
      "stale",
      "Base commit or revision changed. Review the current settings.",
    );
  return { runId, taskType, adapter, base, revision };
}

export function startDetails(store: Store, data: Record<string, unknown>) {
  const { runId, taskType, adapter, base, revision } = checkTarget(store, data);
  const task = data.task as Task;
  if (adapter === "demo") {
    requireState(
      isDemo(store.projectRoot) && canonical(task) === canonical(demoTask),
      "Use the original reminders fixture and example task for demo mode.",
    );
  } else
    requireState(adapter === "codex", "Choose demo or configured workers.");
  return { runId, task, adapter, base, revision, taskType };
}

export function checkCore(core: Core) {
  if (!Object.values(core.capabilities().commands).every(Boolean))
    throw new WorkerUnavailable(
      "conflict",
      "Herdr Core capabilities unavailable.",
    );
}

export function submit(
  store: Store,
  core: Core,
  data: Record<string, unknown>,
) {
  if (data.command !== "start")
    throw new CommandError("unsupported", "Expected a start request.");
  return withReceipt(
    store,
    data,
    [
      ...fields,
      ...["replaces", "target", "draft"].filter((k) => Object.hasOwn(data, k)),
    ],
    () =>
      start(
        store,
        core,
        data,
        typeof data.draft === "string" ? id(data.draft) : data.draft === true,
      ),
  );
}

export function submitRemote(
  store: Store,
  core: Core,
  data: Record<string, unknown>,
) {
  return withReceipt(store, data, fields, () => {
    try {
      return transaction(store.db, () => {
        if (
          store.db
            .prepare(
              "SELECT 1 FROM deliveries WHERE project_id=? AND state NOT IN ('reported','accepted','discarded','failed','canceled')",
            )
            .get(store.projectId)
        )
          throw new CommandError("busy", "Another delivery owns this project.");
        return start(store, core, data);
      });
    } catch (error) {
      if (error instanceof CommandError)
        return { noStart: error.message.slice(0, 256) };
      throw error;
    }
  });
}

function start(
  store: Store,
  core: Core,
  data: Record<string, unknown>,
  draft: boolean | string = false,
) {
  const { runId, task, adapter, base, revision, taskType } = startDetails(
    store,
    data,
  );
  checkCore(core);
  const r = create(store, runId, task, adapter === "codex" ? core : undefined, {
    base,
    revision,
    taskType,
    target: data.target,
    ...(draft ? { draft } : {}),
    ...(Object.hasOwn(data, "replaces") ? { replaces: id(data.replaces) } : {}),
  });
  register(store, runId);
  return { runId, state: r.state, version: r.version };
}
