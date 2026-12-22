import { readObject } from "../storage/artifacts.ts";
import type { Components } from "../factory/shared-source.ts";
import { CommandError } from "../contract.ts";
import { requireState } from "../delivery/git.ts";
import { hash } from "../digest.ts";
import {
  compareFiles,
  reviewModels,
  pinned,
  prepareDraft,
  prepareFiles,
  discardDraft,
} from "../factory/editor.ts";
import { canonical } from "../factory/profile.ts";
import {
  checkout,
  differences,
  fingerprint,
  readTree,
} from "../factory/repository.ts";
import { checkDirectory } from "../factory/paths.ts";
import { saveTree } from "../factory/save.ts";
import { resolveFactory } from "../factory/resolve.ts";
import {
  active,
  frozenSources,
  showFactory,
  ready,
  registerRevision,
  revisionSource,
} from "../factory/revisions.ts";
import { resolveThreshold } from "../improve/candidate.ts";
import { assertCheckout } from "../projects/identity.ts";
import type { Store } from "../storage/store.ts";
import { events, record } from "./events.ts";
import { decide, review, switchRevision } from "./service.ts";

type Input = Record<string, unknown>;
type Bound = NonNullable<ReturnType<typeof checkout>>;
const stale =
  "The files or revision changed. Review the current differences again.";
function equal(a: Buffer | undefined, b: Buffer | undefined) {
  return a === b || !!(b && a?.equals(b));
}

function combine(original?: Buffer, disk?: Buffer, draft?: Buffer) {
  if (!original || !disk || !draft) return null;
  const old = original.toString(),
    left = disk.toString(),
    right = draft.toString();
  if (
    !old ||
    !left.startsWith(old) ||
    !right.startsWith(old) ||
    left === old ||
    right === old
  )
    return null;
  const addition = right.slice(old.length);
  if (left.includes(addition)) return null;
  return (
    left +
    (left.endsWith("\n") || addition.startsWith("\n") ? "" : "\n") +
    addition
  );
}

function decisionCandidate(store: Store, decision: Input, base: string) {
  const state = review(store);
  const options = [
    state.undo,
    ...state.proposals.map((p) => p.approval),
    ...state.benchmarks.map((b) => b.approval),
  ];
  const exact = options.find((d) => d && canonical(d) === canonical(decision));
  requireState(
    exact,
    "Approval evidence changed. Review the latest comparison.",
  );
  if ("experiment" in exact && exact.experiment === null)
    return resolveThreshold(store, base).resolved;
  const revision = "previous" in exact ? exact.previous : exact.candidate;
  return prepareDraft(
    store,
    { source: revision, mode: "revision", token: null, edits: [] },
    false,
  ).resolved;
}

export function sharedFiles(
  components: Components | undefined,
  read: (digest: string) => Buffer,
) {
  const result = new Map<string, Buffer>();
  for (const p of components?.pins ?? []) {
    const prefix = "Shared/" + p.alias + "/";
    result.set(
      prefix + "revision",
      Buffer.from(
        [p.identity, p.path || ".", p.ref || "HEAD", p.commit, ""].join("\n"),
      ),
    );
    for (const file of p.files)
      result.set(prefix + "source/" + file.path, read(file.digest));
  }
  for (const file of components?.effective ?? [])
    result.set("Effective/" + file.path, read(file.digest));
  return result;
}

function plan(store: Store, input: Input, root: Bound) {
  assertCheckout(store);
  const { activeRevision: base, generation } = active(store);
  const { mode, source, token } = input;
  if (!base || base !== input.base || input.generation !== generation)
    throw new CommandError("stale", stale);
  const editing = mode === "edit",
    onDisk = mode === "disk";
  const previous = events(store).some(
    (e) => e.kind !== "reject" && e.previous === source,
  );
  const decision =
    mode === "decision"
      ? (input.decision as Input)
      : onDisk
        ? root.decision
        : null;
  requireState(
    typeof source === "string" &&
      (source === base ||
        previous ||
        source === root.saved ||
        revisionSource(store, source)),
    "Select a stored factory or review generated changes in Improve.",
  );
  requireState(
    editing ||
      ((onDisk || mode === "revision" || mode === "decision") &&
        token === null &&
        Array.isArray(input.edits) &&
        !input.edits.length),
    "Choose a draft or stored revision.",
  );
  requireState(
    mode !== "decision" || decision,
    "Choose an eligible improvement.",
  );
  const directory = root.directory;
  checkDirectory(store, directory);
  requireState(
    !Object.hasOwn(input, "destination"),
    "Use the bound factory folder.",
  );
  requireState(
    input.saveOnly === undefined || typeof input.saveOnly === "boolean",
    "Choose a valid save action.",
  );
  const original = pinned(store, editing ? source : root.saved);
  const current = pinned(store, base);
  const prepared = decision
    ? { resolved: decisionCandidate(store, decision, base) }
    : onDisk
      ? {
          resolved: resolveFactory(directory, frozenSources(store, root.saved)),
        }
      : prepareDraft(store, input, false);
  if (!prepared.resolved) {
    requireState("diagnostic" in prepared, "The candidate is unavailable.");
    return { diagnostic: prepared.diagnostic };
  }
  let resolved = prepared.resolved;
  const desired = resolved.source.files;
  const disk = readTree(store, directory, [
    ...original.keys(),
    ...desired.keys(),
  ]);
  const diskKey = fingerprint(disk);
  const kind =
    decision?.command === "approve"
      ? "approve"
      : decision?.command === "undo" || (mode === "revision" && previous)
        ? "restore"
        : onDisk
          ? "disk"
          : "manual";
  const conflicts = [];
  const changesOutside = differences(original, disk);
  const resolution = input.resolution as
    | { fingerprint: string; choices: Record<string, string> }
    | undefined;
  if (resolution && resolution.fingerprint !== diskKey)
    throw new CommandError("stale", stale);
  const pending = root.decision && root.saved === resolved.revision;
  if (decision) {
    const matching =
      fingerprint(current) === diskKey ||
      (pending &&
        canonical(root.decision) === canonical(decision) &&
        fingerprint(desired) === diskKey);
    if (!matching)
      return {
        blocked: true,
        base,
        generation,
        directory,
        changed: differences(current, disk),
        changes: compareFiles(current, disk),
      };
  } else if (editing && changesOutside.length) {
    const next = new Map(desired);
    for (const path of changesOutside) {
      const old = original.get(path),
        left = disk.get(path),
        right = desired.get(path);
      if (equal(left, right)) continue;
      const combined = combine(old, left, right);
      const choice = resolution?.choices?.[path];
      if (choice === "disk" && left) next.set(path, left);
      else if (choice === "combine" && combined !== null)
        next.set(path, Buffer.from(combined));
      else if (choice !== "draft" || (!old && left)) {
        conflicts.push({
          path,
          original: old?.toString() ?? null,
          disk: left?.toString() ?? null,
          draft: right?.toString() ?? null,
          combined,
          canReplace: !!old,
        });
      }
    }
    if (!conflicts.length) {
      const merged = prepareFiles(
        next,
        [],
        undefined,
        undefined,
        frozenSources(store, source),
      );
      if (!merged.resolved) return { diagnostic: merged.diagnostic };
      for (const path of changesOutside) {
        if (
          resolution?.choices?.[path] === "disk" &&
          !equal(disk.get(path), merged.resolved.source.files.get(path))
        )
          return {
            diagnostic: {
              file: path,
              field: "/",
              code: "invalid" as const,
              severity: "error" as const,
              line: 1,
              message:
                "Keep the reference to this file to use the disk version.",
            },
          };
      }
      resolved = merged.resolved;
    }
  }
  const conflict = conflicts.length > 0;
  const candidate = resolved.revision;
  const files = resolved.source.files;
  const writes = conflict ? [] : compareFiles(disk, files);
  requireState(
    !onDisk || !writes.length,
    "Review the files on disk again before activation.",
  );
  requireState(
    !root.decision || decision || candidate !== root.saved,
    "Use History to review the pending decision.",
  );
  const activation =
    !conflict && writes.length && fingerprint(current) !== diskKey
      ? compareFiles(current, files)
      : [];
  const changes =
    conflict || writes.length ? [...writes] : compareFiles(current, files);
  const before = showFactory(store, base).manifest.components;
  const after = resolved.manifest.components;
  if (!conflict && (before || after))
    changes.push(
      ...compareFiles(
        sharedFiles(before, (d) => readObject(store.root, d)),
        sharedFiles(after, (d) => resolved.source.objects.get(d)!),
      ),
    );
  const comparison = hash(
    canonical({
      project: store.projectId,
      directory,
      base,
      generation,
      mode,
      kind,
      source,
      token,
      diskKey,
      candidate,
      decision,
      edits: input.edits,
      resolution,
      conflict,
    }),
  );
  const repository = {
    directory,
    fingerprint: diskKey,
    conflicts,
    writes: writes.length,
    activation,
    canActivate: candidate !== base,
    pending: !!decision,
  };
  return {
    disk,
    resolved,
    decision,
    review: {
      base,
      generation,
      kind,
      source,
      changes,
      candidate,
      comparison,
      repository,
    },
  };
}

export function reviewFiles(store: Store, input: Input, root: Bound) {
  const result = plan(store, input, root);
  if (result.blocked) return result;
  if (!result.review) return { diagnostic: result.diagnostic };
  return {
    ...result.review,
    modelPlan: reviewModels(result.resolved),
    files: undefined,
    diagnostic: undefined,
  };
}

export function commitFiles(
  store: Store,
  input: Input,
  root: Bound,
  requestId: string,
) {
  const { review: r, resolved, disk, decision } = plan(store, input, root);
  if (
    !r ||
    !disk ||
    !resolved ||
    r.repository.conflicts.length ||
    r.comparison !== input.comparison ||
    r.candidate !== input.candidate
  )
    throw new CommandError("stale", stale);
  const { candidate, base, generation, source, comparison, repository } = r;
  const only = input.saveOnly === true;
  requireState(
    only ? repository.writes : repository.canActivate,
    "Choose an available save action.",
  );
  requireState(
    ready(store, base),
    "Restore the current factory evidence before saving.",
  );
  if (decision && only) decide(store, decision, true);
  registerRevision(store, resolved, new Date().toISOString());
  saveTree(
    store,
    requestId,
    root.directory,
    disk,
    resolved.source.files,
    candidate,
  );
  if (input.mode === "edit") discardDraft(store, input.token);
  store.db
    .prepare(
      "UPDATE factory_checkout SET saved=?,unactivated=?,decision=? WHERE project_id=?",
    )
    .run(
      candidate,
      only ? 1 : 0,
      only && decision ? JSON.stringify(decision) : null,
      store.projectId,
    );
  if (only) return { saved: candidate, ...active(store) };
  if (decision) return decide(store, decision);
  switchRevision(store, base, generation, candidate);
  return record(store, {
    kind: r.kind === "restore" ? "restore" : "manual",
    proposal: comparison,
    source,
    previous: base,
    revision: candidate,
    generation: generation + 1,
  });
}
