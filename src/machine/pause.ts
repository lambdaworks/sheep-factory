import type { Store } from "../storage/store.ts";

export function pauseAutomations(store: Store) {
  store.db
    .prepare("DELETE FROM event_grants WHERE project_id=?")
    .run(store.projectId);
  store.db
    .prepare(
      "UPDATE event_deliveries SET status='rejected',detail='Factory generation changed.' WHERE project_id=? AND status='pending'",
    )
    .run(store.projectId);
  store.db
    .prepare("UPDATE schedules SET enabled=0 WHERE project_id=?")
    .run(store.projectId);
  store.db
    .prepare(
      "UPDATE occurrences SET status='stale',detail='Factory generation changed.' WHERE project_id=? AND status='pending'",
    )
    .run(store.projectId);
}
