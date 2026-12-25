import { createHash } from "node:crypto";
import { lstatSync } from "node:fs";
import { join, relative } from "node:path";
import { checkDirectory, safePath } from "./paths.ts";
import type { Store } from "../storage/store.ts";
import { hash } from "../digest.ts";
import { git } from "../delivery/git.ts";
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

export function committedFiles(store: Store, commit: string) {
  const root = checkout(store);
  if (!root) return {};
  const folder = relative(store.projectRoot, root.directory);
  const files: Record<string, string> = {};
  let listing: string;
  try {
    const prefix = git(store.projectRoot, "rev-parse", "--show-prefix");
    listing = git(
      store.projectRoot,
      "ls-tree",
      "-rz",
      "--full-tree",
      commit + ":" + prefix + folder,
    );
  } catch {
    return files;
  }
  for (const line of listing.split("\0")) {
    const match = /^\d+ blob ([0-9a-f]+)\t([^]+)$/.exec(line);
    if (match) files[match[2]!] = match[1]!;
  }
  return files;
}

function uncommitted(files: Files, commit: Record<string, string>) {
  return [...files].flatMap(([path, bytes]) => {
    const id = createHash(commit[path]?.length === 64 ? "sha256" : "sha1")
      .update("blob " + bytes.length + "\0")
      .update(bytes)
      .digest("hex");
    return id === commit[path] ? [] : [path];
  });
}

export function repositoryStatus(
  store: Store,
  active: string | null,
  commit?: Record<string, string>,
) {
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
    const current = pinned(store, active);
    const activeChanges = differences(current, disk);
    const edited = commit && new Set(uncommitted(disk, commit));
    return {
      directory,
      saved,
      revision,
      source,
      changed,
      deleted: changed.filter((path) => !disk.has(path)),
      activeChanges,
      uncommitted: edited
        ? activeChanges.filter((path) =>
            disk.has(path) ? edited.has(path) : path in commit,
          )
        : undefined,
      activeCommitted: commit
        ? !uncommitted(current, commit).length
        : undefined,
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
