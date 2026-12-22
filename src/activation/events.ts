import { userInfo } from "node:os";
import { requireState } from "../delivery/git.ts";
import { digestOf } from "../improve/replay.ts";
import type { Store } from "../storage/store.ts";
import type { Policy, sample } from "./observe.ts";

export type Target = {
  proposal: string;
  comparison: string;
  candidate: string;
  base: string;
  generation: number;
  experiment: string | null;
};
type Change = {
  proposal: string;
  previous: string;
  revision: string;
  generation: number;
} & (
  | {
      kind: "approve";
      comparison: string;
      experiment: string | null;
      policy: Policy;
      prior: ReturnType<typeof sample>;
    }
  | { kind: "manual" | "restore"; source: string }
  | { kind: "undo"; activation: string }
  | { kind: "reject"; reason: string; experiment: string | null }
);
export function record(store: Store, change: Change) {
  const data = {
    ...change,
    projectId: store.projectId,
    actor: userInfo().username,
    at: new Date().toISOString(),
  };
  const digest = digestOf(data);
  store.db
    .prepare("INSERT INTO revision_events VALUES(?,?,?,?,?,?,?,?)")
    .run(
      store.projectId,
      change.kind,
      change.proposal,
      change.generation,
      change.previous,
      change.revision,
      digest,
      JSON.stringify(data),
    );
  // A decision saved to the checkout without activating stays pending only
  // while its proposal is undecided and the generation is unchanged.
  const saved = store.db
    .prepare("SELECT decision FROM factory_checkout WHERE project_id=?")
    .get(store.projectId)?.decision;
  if (
    saved &&
    (change.kind !== "reject" ||
      (JSON.parse(String(saved)) as { proposal?: unknown }).proposal ===
        change.proposal)
  )
    store.db
      .prepare("UPDATE factory_checkout SET decision=NULL WHERE project_id=?")
      .run(store.projectId);
  return { ...data, digest };
}
export function events(store: Store) {
  return store.db
    .prepare(
      "SELECT digest,payload FROM revision_events WHERE project_id=? ORDER BY rowid DESC",
    )
    .all(store.projectId)
    .map((row) => {
      const value = JSON.parse(String(row.payload));
      requireState(
        value.projectId === store.projectId && digestOf(value) === row.digest,
        "Activation evidence failed verification.",
      );
      return { ...value, digest: row.digest } as ReturnType<typeof record>;
    });
}
export function undecided(store: Store, proposal: string) {
  requireState(
    !store.db
      .prepare(
        "SELECT 1 FROM revision_events WHERE project_id=? AND proposal=? AND kind IN ('approve','reject')",
      )
      .get(store.projectId, proposal),
    "A final owner decision already exists.",
  );
}
