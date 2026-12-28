import { CommandError } from "../contract.ts";
import { type Store } from "../storage/store.ts";
import { transaction } from "../storage/database.ts";
import { requireState } from "./git.ts";
import { load, save, type Run } from "./records.ts";
import { releaseFolder } from "./queue.ts";

export function current(store: Store, r: Run) {
  requireState(
    r.work.startsWith(store.root + "/delivery-") &&
      r.root === store.projectRoot,
    "Only the original delivery store can mutate this run.",
  );
  if (load(store, r.runId).version !== r.version)
    throw new CommandError("stale", "Refresh this delivery before continuing.");
}
export function update(store: Store, r: Run, change: () => void) {
  transaction(store.db, () => {
    current(store, r);
    change();
  });
}
export function stop(
  store: Store,
  r: Run,
  state: Run["state"],
  reason: string,
) {
  update(store, r, () => {
    r.state = state;
    r.reason = reason;
    save(store, r, state);
  });
  return r;
}

export function requestCancel(store: Store, r: Run) {
  requireState(
    ["queued", "running", "await_gate", "inspection"].includes(r.state),
    "Cancel only an active delivery.",
  );
  if (r.state === "queued") {
    stop(store, r, "canceled", "Canceled before it started.");
    releaseFolder(r);
    return r;
  }
  return r.job
    ? stop(store, r, "canceling", "Waiting for the terminal to exit.")
    : stop(store, r, "canceled", "No live execution.");
}

export function resume(store: Store, r: Run) {
  current(store, r);
  if (r.state === "inspection") {
    requireState(
      !r.routeBlocked,
      "No safe route is available. Cancel this run and correct the workflow.",
    );
    update(store, r, () => {
      r.state = "running";
      delete r.reason;
      save(store, r, "reconciling");
    });
  }
  return r;
}
