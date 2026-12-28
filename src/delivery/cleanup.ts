import { type Store } from "../storage/store.ts";
import { git, requireState, verifyWorktree } from "./git.ts";
import { load, save, type Run } from "./records.ts";
import { update } from "./transitions.ts";

export const endedStates = [
  "reported",
  "discarded",
  "accepted",
  "canceled",
  "failed",
];

export function unchanged(store: Store, r: Run) {
  verifyWorktree(r.root, r.work, store.root);
  return (
    !git(r.work, "status", "--porcelain", "--ignored") &&
    git(r.work, "rev-parse", "HEAD") === r.workHead
  );
}

export function clean(store: Store, runId: string) {
  const r = load(store, runId);
  requireState(endedStates.includes(r.state), "Delivery is still active.");
  if (r.cleaned) return r;
  update(store, r, () => {
    requireState(
      unchanged(store, r),
      "Preserve unexpected worktree edits for inspection.",
    );
    git(r.root, "worktree", "remove", r.work);
    r.cleaned = true;
    save(store, r, "cleaned");
  });
  return r;
}

export function tidy(store: Store, r: Run) {
  if (
    store.db.isTransaction ||
    r.cleaned ||
    r.job ||
    !["reported", "accepted", "discarded"].includes(r.state)
  )
    return r;
  try {
    clean(store, r.runId);
  } catch {}
  return r;
}
