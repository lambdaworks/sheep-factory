import { lstatSync } from "node:fs";
import { join } from "node:path";
import { checkDirectory, safePath } from "./paths.ts";
import type { Store } from "../storage/store.ts";
import { hash } from "../digest.ts";
import { canonical } from "./profile.ts";
import { discoverResources, skippedIssues } from "./portable.ts";
import { Source, rootFile } from "./source.ts";
import { pinned, draftInfo } from "./editor.ts";
import { frozenSources } from "./revisions.ts";
import { resolveFactory } from "./resolve.ts";

export type Files = Map<string, Buffer>;
export function checkout(store: Store) {
  const row = store.db
    .prepare(
      "SELECT folder,saved,unactivated,decision FROM factory_checkout WHERE project_id=?",
    )
    .get(store.projectId);
  if (!row) return null;
  return {
    directory: join(store.projectRoot, String(row.folder)),
    saved: String(row.saved),
    unactivated: row.unactivated === 1,
    decision: row.decision
      ? (JSON.parse(String(row.decision)) as Record<string, unknown>)
      : null,
  };
}
export function fingerprint(files: Files) {
  return hash(
    canonical(
      [...files.keys()]
        .sort()
        .map((name) => ({ path: name, digest: hash(files.get(name)!) })),
    ),
  );
}
export function differences(before: Files, after: Files) {
  return [...new Set([...before.keys(), ...after.keys()])]
    .sort()
    .filter(
      (path) => !after.has(path) || !before.get(path)?.equals(after.get(path)!),
    );
}

export function readTree(
  store: Store,
  directory: string,
  known: Iterable<string>,
) {
  checkDirectory(store, directory);
  const source = new Source(directory);
  discoverResources(source);
  for (const path of new Set([rootFile, ...known])) {
    if (lstatSync(safePath(directory, path), { throwIfNoEntry: false }))
      source.capture(path);
  }
  for (const path of source.files.keys()) safePath(directory, path);
  return source.files;
}

export function repositoryStatus(store: Store, active: string | null) {
  const root = checkout(store);
  if (!root || !active) return null;
  const { directory, saved } = root;
  const draft = draftInfo(store);
  const source = String(
    draft?.source ?? (root.unactivated && !root.decision ? saved : active),
  );
  try {
    const baseline = pinned(store, source);
    const disk = readTree(store, directory, [
      ...baseline.keys(),
      ...pinned(store, saved).keys(),
    ]);
    const changed = differences(baseline, disk);
    let revision: string | null = null,
      issue = "",
      skipped: string[] = [];
    try {
      const resolved = resolveFactory(directory, frozenSources(store, saved));
      revision = resolved.revision;
      skipped = skippedIssues(resolved.source).map((d) => d.file);
    } catch (e) {
      issue = e instanceof Error ? e.message : "Review the files on disk.";
    }
    return {
      directory,
      saved,
      revision,
      source,
      changed,
      deleted: changed.filter((path) => !disk.has(path)),
      activeChanges: differences(pinned(store, active), disk),
      fingerprint: fingerprint(disk),
      issue,
      skipped,
      pending: !!root.decision && saved === revision,
    };
  } catch (error) {
    return {
      directory,
      saved,
      source,
      revision: null,
      changed: [],
      deleted: [],
      issue:
        error instanceof Error
          ? error.message
          : "Cannot read the factory folder.",
    };
  }
}
