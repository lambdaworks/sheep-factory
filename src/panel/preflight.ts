import { runOverrides } from "../factory/automation.ts";
import { requireExecution, runServers } from "../delivery/policy.ts";
import { requireMcp } from "../mcp/approvals.ts";
import { resolveEntry } from "../delivery/entry.ts";
import { active, showFactory } from "../factory/revisions.ts";
import { CommandError } from "../contract.ts";
import { requireCodex } from "../delivery/codex.ts";
import { requireState } from "../delivery/git.ts";
import {
  checkDescription,
  checkPlan,
  checkSessions,
  checkSlot,
} from "../delivery/intake.ts";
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

export function preflight(
  store: Store,
  core: Core,
  data: Record<string, unknown>,
) {
  if (
    typeof data.revision === "string" &&
    /^[a-f0-9]{64}$/.test(data.revision) &&
    data.revision !== active(store).activeRevision
  )
    showFactory(store, data.revision);
  const { revision, generation, manifest } = checkPlan(store);
  if (data.generation !== generation)
    throw new CommandError(
      "stale",
      "Factory changed. Refresh and review the new revision.",
    );
  const { task, runId, adapter, base } = startDetails(store, data);
  checkDescription(store, task);
  if (data.target !== undefined)
    requireState(
      !runOverrides.some((key) => Object.hasOwn(data, key)),
      "Remove per-run overrides from direct starts.",
    );
  const entry = resolveEntry(store, manifest, data.target);
  requireExecution(manifest, store.projectRoot, base, entry);
  if (adapter !== "demo") requireMcp(store, runServers(manifest, entry));
  const summary = {
    entry,
    base,
    revision,
    generation,
    projectId: store.projectId,
    diagnostics: manifest.diagnostics ?? [],
  };
  if (data.daily !== null) {
    requireState(
      !entry,
      "Choose a repository automation for targeted schedules.",
    );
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
  if (!entry) checkSessions(manifest, worker?.binary);
  return { ...summary, auth: worker?.auth ?? "demo" };
}
