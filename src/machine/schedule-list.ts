import type { Store } from "../storage/store.ts";
import type { Task } from "../delivery/protocol.ts";
import { id } from "../contract.ts";
import { preview, type Daily } from "./calendar.ts";
import {
  automationSchedules,
  conversion,
  type CronSpec,
} from "./automation-schedules.ts";
import { active } from "../factory/revisions.ts";

export type Spec = Daily & { revision: string; generation: number } & (
    | { adapter: "demo" | "codex"; taskType: string; task: Task }
    | { adapter: "benchmark"; candidate: string; suite: string }
  );

export function schedules(store: Store) {
  const grants = store.db
    .prepare("SELECT * FROM schedules WHERE project_id=? ORDER BY id")
    .all(store.projectId)
    .map((r) => ({
      id: String(r.id),
      enabled: !!r.enabled,
      spec: JSON.parse(String(r.spec)) as Spec | CronSpec,
    }));
  const current = active(store);
  const candidates = automationSchedules(store);
  const used = new Set(
    store.db
      .prepare(
        "SELECT path FROM factory_files WHERE project_id=? AND revision=? AND path GLOB 'automations/*/automation.md'",
      )
      .all(store.projectId, current.activeRevision)
      .map((r) => String(r.path).toLowerCase()),
  );
  const definitions = candidates.map((row) => {
    const prior = grants.find((g) => g.id === row.id);
    const issue =
      prior && !("automation" in prior.spec)
        ? "A local schedule already uses this ID."
        : row.issue;
    const stale =
      !!prior &&
      (prior.spec.revision !== row.spec.revision ||
        prior.spec.generation !== row.spec.generation);
    return {
      ...row,
      issue,
      stale,
      enabled: !!prior?.enabled && !stale && !issue,
    };
  });
  const local = grants.flatMap((row) => {
    if ("automation" in row.spec) return [];
    const stale =
      row.spec.revision !== current.activeRevision ||
      row.spec.generation !== current.generation;
    const candidate = conversion(row.id, row.spec);
    const convert = stale
      ? undefined
      : candidate.path && used.has(candidate.path)
        ? { reason: "This automation folder is already in use." }
        : candidate;
    return [
      { ...row, spec: row.spec, convert, next: preview(row.spec, store.now()) },
    ];
  });
  return [...definitions, ...local];
}

export function history(store: Store, key: string, limit = -1) {
  return store.db
    .prepare(
      "SELECT datetime(instant/1000,'unixepoch') AS utc,status,detail,run_id AS runId FROM occurrences WHERE project_id=? AND id=? ORDER BY instant DESC LIMIT ?",
    )
    .all(store.projectId, id(key), limit);
}

export function scheduleRows(store: Store) {
  return schedules(store).map((row) => ({
    ...row,
    recent: history(store, row.id, 5),
  }));
}
