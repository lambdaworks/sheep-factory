import { relative } from "node:path";
import { CommandError } from "../contract.ts";
import { requireState } from "../delivery/git.ts";
import { hash } from "../digest.ts";
import { pauseAutomations } from "../machine/pause.ts";
import { linkedRunners, runnerQueue } from "../machine/runner-queue.ts";
import { assertCheckout } from "../projects/identity.ts";
import { hasActiveWork } from "../projects/registry.ts";
import type { Store } from "../storage/store.ts";
import { draftInfo, pinned } from "./editor.ts";
import { canonical } from "./profile.ts";
import { identity } from "./publication.ts";
import { checkout, differences, fingerprint, readTree } from "./repository.ts";
import { active } from "./revisions.ts";
import { saveTree } from "./save.ts";

function blocked(store: Store) {
  if (
    hasActiveWork(store, store.projectId) ||
    store.db
      .prepare(
        "SELECT 1 FROM occurrences WHERE project_id=? AND status='claimed'",
      )
      .get(store.projectId)
  )
    return "Finish or cancel active runs and resolve pending reviews before removing this factory.";
  const queue = runnerQueue(store);
  if (queue.some((item) => !item.abandoned && !item.receipt))
    return "Resolve queued runs in Remote runs before removing this factory.";
  const runners = linkedRunners(store);
  for (const item of queue) {
    if (item.abandoned || !item.assignment) continue;
    const target = item.assignment;
    const runner = runners.find(
      (r) =>
        r.name === target.name &&
        r.projectId === target.projectId &&
        r.snapshot.identity === target.identity,
    );
    const run = runner?.snapshot.runs.find(
      (r: { runId: string }) => r.runId === item.runId,
    );
    if (
      run &&
      !["reported", "discarded", "accepted", "canceled", "failed"].includes(
        run.state,
      )
    )
      return "Finish remote runs and refresh runners before removing this factory.";
  }
  if (draftInfo(store))
    return "Save or discard your factory draft before removing this factory.";
  return "";
}

function inspect(store: Store) {
  assertCheckout(store);
  const binding = active(store);
  const root = checkout(store);
  requireState(
    root && binding.activeRevision,
    "There is no active factory in this project.",
  );
  const directory = root.directory;
  const folder = relative(store.projectRoot, directory);
  const state = {
    projectId: store.projectId,
    ...binding,
    directory,
    folder,
    saved: root.saved,
    blocked: blocked(store),
  };
  let disk,
    stamp,
    issue = "";
  try {
    const saved = pinned(store, root.saved);
    const current = readTree(store, directory, saved.keys());
    requireState(!differences(saved, current).length, "Files changed on disk.");
    stamp = identity(directory);
    disk = current;
  } catch {
    issue =
      "Factory files changed or are unavailable. You can disconnect safely. Review the files on disk before deleting them.";
  }
  const files = disk ? [...disk.keys()].sort() : [];
  const comparison = hash(
    canonical({
      ...state,
      files,
      stamp: stamp ?? null,
      tree: disk ? fingerprint(disk) : null,
    }),
  );
  return { review: { ...state, files, issue, comparison }, disk };
}

export function reviewRemoval(store: Store) {
  return inspect(store).review;
}

export function removeFactory(
  store: Store,
  input: Record<string, unknown>,
  requestId: string,
) {
  requireState(
    store.db.isTransaction,
    "Removal requires a receipt transaction.",
  );
  const { mode } = input;
  requireState(
    mode === "disconnect" || mode === "delete",
    "Choose how to remove the factory.",
  );
  const { review, disk } = inspect(store);
  requireState(!review.blocked, review.blocked);
  if (input.comparison !== review.comparison)
    throw new CommandError(
      "stale",
      "The factory changed. Review removal again.",
    );
  if (mode === "delete") {
    requireState(disk && !review.issue, review.issue);
    saveTree(store, requestId, review.directory, disk, new Map(), null);
  }
  pauseAutomations(store);
  store.db
    .prepare(
      "INSERT INTO factory_disconnects(project_id,generation,folder,request_id) VALUES(?,?,?,?)",
    )
    .run(store.projectId, review.generation, review.folder, requestId);
  store.db
    .prepare("DELETE FROM factory_checkout WHERE project_id=?")
    .run(store.projectId);
  store.db
    .prepare("DELETE FROM factory_bindings WHERE project_id=?")
    .run(store.projectId);
  return { disconnected: true, deleted: mode === "delete" ? review.files : [] };
}
