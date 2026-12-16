import { CommandError } from "../contract.ts";
import { requireCodex } from "../delivery/codex.ts";
import { git, requireState } from "../delivery/git.ts";
import { checkTask, checkPlan, checkSlot } from "../delivery/intake.ts";
import { probe } from "../delivery/isolation.ts";
import { checkCore, startDetails } from "../delivery/submit.ts";
import { previewDelivery } from "../machine/schedules.ts";
import type { Core } from "../runtime/core.ts";
import type { Store } from "../storage/store.ts";

export function checkAvailability(store: Store, core: Core, runId: string) {
  checkSlot(store, runId);
  try {
    checkCore(core);
  } catch {
    throw new CommandError(
      "conflict",
      "Herdr Core is unavailable. Check that hc is installed and Core is running, then review again.",
    );
  }
}

// A preview grants no authority. Start and schedule still validate independently.
export function preflight(
  store: Store,
  core: Core,
  data: Record<string, unknown>,
) {
  const { revision, generation } = checkPlan(store);
  if (data.generation !== generation)
    throw new CommandError(
      "stale",
      "Factory changed. Refresh and review the new revision.",
    );
  const { task, runId, adapter, base } = startDetails(store, data);
  const { files } = checkTask(store, task);
  const tests = files.filter((file) => /\.test\.[cm]?js$/.test(file));
  requireState(
    tests.some((file) => !git(store.projectRoot, "ls-tree", base, "--", file)),
    "Choose a new regression test path. The selected test files already exist in the base commit.",
  );
  const summary = {
    files,
    base,
    revision,
    generation,
    projectId: store.projectId,
  };
  if (data.daily !== null) {
    const daily = data.daily as Record<string, unknown>;
    requireState(
      daily && typeof daily.key === "string",
      "Enter a schedule ID.",
    );
    const next = previewDelivery(store, daily.key, {
      time: daily.time,
      zone: daily.zone,
      adapter,
      taskType: data.taskType,
      task,
    });
    return { ...summary, next };
  }
  checkAvailability(store, core, runId);
  const worker = adapter === "codex" ? requireCodex(store, core) : undefined;
  requireState(
    probe(worker?.binary),
    "Worker isolation or Codex startup failed. Check delivery probe before starting.",
  );
  return { ...summary, auth: worker?.auth ?? "demo" };
}
