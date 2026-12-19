import type { Store } from "../storage/store.ts";
import type { Task } from "../delivery/protocol.ts";
import { id } from "../contract.ts";
import { preview, type Daily } from "./calendar.ts";

export type Spec = Daily & { revision: string; generation: number } & (
    | { adapter: "demo" | "codex"; taskType: string; task: Task }
    | { adapter: "benchmark"; candidate: string; suite: string }
  );

export function schedules(store: Store) {
  return store.db
    .prepare("SELECT * FROM schedules WHERE project_id=? ORDER BY id")
    .all(store.projectId)
    .map((r) => {
      const spec: Spec = JSON.parse(String(r.spec));
      return {
        id: String(r.id),
        enabled: !!r.enabled,
        spec,
        next: preview(spec, store.now()),
      };
    });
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
