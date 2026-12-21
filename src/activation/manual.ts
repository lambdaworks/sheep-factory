import { CommandError } from "../contract.ts";
import { requireState } from "../delivery/git.ts";
import {
  createReviewedFactory,
  destination,
  starterDestination,
} from "../factory/destination.ts";
import { hash } from "../digest.ts";
import { discardDraft, prepareDraft } from "../factory/editor.ts";
import { canonical } from "../factory/profile.ts";
import {
  active,
  bindFactory,
  ready,
  registerRevision,
  revisionSource,
} from "../factory/revisions.ts";
import { assertCheckout } from "../projects/identity.ts";
import type { Store } from "../storage/store.ts";
import { events, record } from "./events.ts";
import { switchRevision } from "./service.ts";

function prepare(store: Store, input: Record<string, unknown>) {
  assertCheckout(store);
  const { activeRevision: base, generation } = active(store);
  if (input.base !== base || input.generation !== generation)
    throw new CommandError(
      "stale",
      "The active factory changed. Review against the current generation.",
    );
  const { source, mode } = input;
  requireState(
    typeof source === "string" && (base || mode === "edit"),
    "Select a factory to edit.",
  );
  const previous = events(store).some(
    (e) => e.kind !== "reject" && e.previous === source,
  );
  requireState(
    source === base || previous || revisionSource(store, source),
    "Review generated changes in Improve.",
  );
  const result = prepareDraft(store, input);
  if (!result.resolved) return { diagnostic: result.diagnostic };
  const { changes, resolved } = result;
  const candidate = resolved.revision;
  const kind = mode === "revision" && previous ? "restore" : "manual";
  let target;
  if (Object.hasOwn(input, "destination")) {
    requireState(
      !base && mode === "edit" && starterDestination(store, source),
      "Only a new project starter can create files.",
    );
    target = destination(store, input.destination);
  }
  const comparison = hash(
    canonical({
      project: store.projectId,
      base,
      generation,
      source,
      mode,
      kind,
      candidate,
      changes,
      token: input.token,
      ...(target ? { target } : {}),
    }),
  );
  return {
    resolved,
    target,
    review: {
      base,
      generation,
      candidate,
      source,
      kind,
      changes,
      comparison,
    } as const,
  };
}

export function reviewFactory(store: Store, input: Record<string, unknown>) {
  const result = prepare(store, input);
  if (!result.review) return { diagnostic: result.diagnostic };
  const { blueprint, workers, scorer } = result.resolved.manifest;
  return {
    ...result.review,
    ...(result.target
      ? {
          destination: result.target.directory,
          files: result.resolved.manifest.files.map((f) => f.path),
        }
      : {}),
    modelPlan: {
      stages: blueprint.stages.map(({ worker, name }) => {
        const { model, reasoningLevel } = workers[worker]!.harness;
        return {
          ...(blueprint.stages.length > 3 ? { name } : {}),
          worker,
          model,
          reasoning: reasoningLevel,
        };
      }),
      scorer: scorer && { model: scorer.model },
    },
  };
}

// Called inside the panel receipt transaction. Rebuild from the frozen source
// and the submitted edits so a review cannot authorize different bytes.
export function activateFactory(
  store: Store,
  input: Record<string, unknown>,
  onRollback: (remove: () => void) => void,
) {
  requireState(store.db.isTransaction, "Activation requires a transaction.");
  const { resolved, review, target } = prepare(store, input);
  if (
    !resolved ||
    !review ||
    review.candidate !== input.candidate ||
    review.comparison !== input.comparison
  )
    throw new CommandError(
      "stale",
      "The files or review changed. Review the complete diff again.",
    );
  const { base, generation, candidate, source, comparison, kind, changes } =
    review;
  if (target) {
    discardDraft(store, input.token);
    return createReviewedFactory(store, target, resolved, onRollback);
  }
  requireState(
    changes.length && candidate !== base,
    "No factory changes to activate.",
  );
  if (base)
    requireState(
      ready(store, base),
      "Restore the current factory evidence before switching.",
    );
  registerRevision(store, resolved, new Date().toISOString());
  if (input.mode === "edit") discardDraft(store, input.token);
  if (!base) return bindFactory(store, candidate);
  switchRevision(store, base, generation, candidate);
  return record(store, {
    kind,
    proposal: comparison,
    source,
    previous: base,
    revision: candidate,
    generation: generation + 1,
  });
}
