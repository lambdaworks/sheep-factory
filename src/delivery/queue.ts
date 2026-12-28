import { readdirSync, rmdirSync } from "node:fs";
import { dirname } from "node:path";
import { machineName } from "../projects/machine.ts";
import { hasSlot } from "../projects/registry.ts";
import { transaction } from "../storage/database.ts";
import type { Store } from "../storage/store.ts";
import { git } from "./git.ts";
import { load, save, type Run } from "./records.ts";
import { update } from "./transitions.ts";

export function queuePositions(store: Store) {
  const rows = store.db
    .prepare(
      "SELECT run_id FROM deliveries WHERE project_id=? AND state='queued' ORDER BY rowid",
    )
    .all(store.projectId);
  return new Map(rows.map((row, index) => [String(row.run_id), index + 1]));
}

export function releaseFolder(r: Run) {
  try {
    const folder = dirname(r.work);
    if (!readdirSync(folder).length) rmdirSync(folder);
  } catch {}
}

function next(store: Store) {
  return transaction(store.db, () => {
    if (!hasSlot(store)) return undefined;
    const row = store.db
      .prepare(
        "SELECT run_id FROM deliveries WHERE project_id=? AND state='queued' ORDER BY rowid LIMIT 1",
      )
      .get(store.projectId);
    if (!row) return undefined;
    const r = load(store, String(row.run_id));
    update(store, r, () => {
      try {
        git(r.root, "worktree", "add", "--detach", r.work, r.base);
        r.state = "running";
        save(store, r, "admitted");
      } catch {
        releaseFolder(r);
        r.state = "failed";
        r.reason =
          "The worktree couldn’t be created when the run left the queue.";
        save(store, r, "failed");
      }
    });
    return r;
  });
}

export function admit(store: Store) {
  const started: string[] = [];
  for (let r = next(store); r; r = next(store))
    if (r.state === "running") started.push(r.runId);
  return started;
}

export function waitingProjects(store: Store) {
  return store.db
    .prepare(
      "SELECT DISTINCT p.root FROM deliveries d JOIN projects p USING(project_id) WHERE p.machine=? AND d.state='queued' AND d.project_id<>?",
    )
    .all(machineName(store.db), store.projectId)
    .map((row) => String(row.root));
}
