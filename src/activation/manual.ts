import { checkout, readTree, differences } from "../factory/repository.ts";
import { saveTree } from "../factory/save.ts";
import { resolveFactory } from "../factory/resolve.ts";
import { reviewFiles, commitFiles, sharedFiles } from "./files.ts";
import { CommandError } from "../contract.ts";
import { requireState } from "../delivery/git.ts";
import { createReviewedFactory, destination } from "../factory/destination.ts";
import { hash } from "../digest.ts";
import {
  compareFiles,
  discardDraft,
  pinned,
  prepareDraft,
  reviewModels,
} from "../factory/editor.ts";
import { canonical } from "../factory/profile.ts";
import {
  active,
  frozenSources,
  importDirectory,
  importFactory,
  revisionSource,
  starterDestination,
} from "../factory/revisions.ts";
import { assertCheckout } from "../projects/identity.ts";
import type { Store } from "../storage/store.ts";

function prepare(store: Store, input: Record<string, unknown>) {
  assertCheckout(store);
  const { activeRevision: base, generation } = active(store);
  if (input.base !== base || input.generation !== generation)
    throw new CommandError(
      "stale",
      "The active factory changed. Review against the current generation.",
    );
  requireState(!base, "Setup requires an unbound checkout.");
  const { source, mode } = input;
  requireState(
    typeof source === "string" &&
      mode === "edit" &&
      revisionSource(store, source),
    "Select a factory to set up.",
  );
  const result = prepareDraft(store, input);
  if (!result.resolved) return { diagnostic: result.diagnostic };
  const { changes, resolved } = result;
  const candidate = resolved.revision;
  if (resolved.manifest.components)
    changes.push(
      ...compareFiles(
        new Map(),
        sharedFiles(
          resolved.manifest.components,
          (digest) => resolved.source.objects.get(digest)!,
        ),
      ),
    );
  const kind = "manual";
  let target, existing;
  if (starterDestination(store, source)) {
    target = destination(store, input.destination);
  } else {
    requireState(
      !Object.hasOwn(input, "destination"),
      "Only a new project starter can create files.",
    );
    const directory = importDirectory(store, source);
    const original = pinned(store, source);
    const disk = readTree(store, directory, [
      ...original.keys(),
      ...resolved.source.files.keys(),
    ]);
    if (differences(original, disk).length)
      throw new CommandError(
        "stale",
        "The factory changed on disk. Review the current files before setup.",
      );
    existing = { directory, disk };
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
      ...(target ? { target } : { directory: existing?.directory }),
    }),
  );
  return {
    resolved,
    target,
    existing,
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
  const root = checkout(store);
  if (root) return reviewFiles(store, input, root);
  const result = prepare(store, input);
  if (!result.review) return { diagnostic: result.diagnostic };
  return {
    ...result.review,
    diagnostic: undefined,
    ...(result.target
      ? {
          destination: result.target.directory,
          files: result.resolved.manifest.files.map((f) => f.path),
        }
      : {}),
    setupFolder: result.existing?.directory,
    modelPlan: reviewModels(result.resolved),
  };
}

export function activateFactory(
  store: Store,
  input: Record<string, unknown>,
  requestId: string,
) {
  requireState(store.db.isTransaction, "Activation requires a transaction.");
  const root = checkout(store);
  if (root) return commitFiles(store, input, root, requestId);
  requireState(!input.saveOnly, "Select a repository factory to save files.");
  const { resolved, review, target, existing } = prepare(store, input);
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
  discardDraft(store, input.token);
  if (target) return createReviewedFactory(store, target, resolved, requestId);
  requireState(
    existing && review.changes.length,
    "No factory changes to activate.",
  );
  saveTree(
    store,
    requestId,
    existing.directory,
    existing.disk,
    resolved.source.files,
    review.candidate,
    review.source,
  );
  const saved = resolveFactory(
    existing.directory,
    frozenSources(store, review.source),
  );
  requireState(
    saved.revision === review.candidate,
    "The factory changed during setup. Review the files again.",
  );
  return importFactory(store, saved, true);
}
