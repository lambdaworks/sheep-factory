import { randomUUID } from "node:crypto";
import {
  existsSync,
  lstatSync,
  linkSync,
  unlinkSync,
  writeFileSync,
  readFileSync,
  mkdirSync,
  rmdirSync,
  renameSync,
  chmodSync,
} from "node:fs";
import { join, dirname } from "node:path";
import { hash } from "../digest.ts";
import { CommandError } from "../contract.ts";
import { requireState } from "../delivery/git.ts";
import type { Store } from "../storage/store.ts";
import { transaction } from "../storage/database.ts";
import { Source } from "./source.ts";
import {
  checkout,
  differences,
  readTree,
  fingerprint,
  type Files,
} from "./repository.ts";
import { checkDirectory, safePath } from "./paths.ts";
import { disconnected, frozenSources, revisionSource } from "./revisions.ts";
import { resolveFactory } from "./resolve.ts";

type Entry = {
  path: string;
  before: string | null;
  after: string | null;
  mode: number;
};
type Journal = {
  setupSource?: string;
  directory: string;
  requestId: string;
  nonce: string;
  entries: Entry[];
  created: string[];
  removed: string[];
};
const journal = (store: Store) => join(store.root, "save-" + store.projectId);
const stale =
  "Factory files changed on disk. Compare the files and review again.";
function bytes(directory: string, name: string) {
  return lstatSync(safePath(directory, name), { throwIfNoEntry: false })
    ? new Source(directory).capture(name)
    : null;
}
function removeEmpty(directory: string, name: string) {
  try {
    rmdirSync(safePath(directory, name));
  } catch (e) {
    if (
      !["ENOENT", "ENOTEMPTY", "EEXIST"].includes(
        String((e as NodeJS.ErrnoException).code),
      )
    )
      throw e;
  }
}
function scratch(j: Journal, index: number) {
  return ".sheep-" + j.nonce + "-" + index;
}
function publish(j: Journal, index: number, content: Buffer) {
  const entry = j.entries[index]!;
  const temp = safePath(j.directory, scratch(j, index));
  writeFileSync(temp, content, { flag: "wx", mode: 0o600, flush: true });
  chmodSync(temp, entry.mode);
  linkSync(temp, safePath(j.directory, entry.path));
}

export function recoverSave(store: Store) {
  const path = journal(store);
  if (!existsSync(path)) return;
  return transaction(store.db, () => {
    if (!existsSync(path)) return;
    const j: Journal = JSON.parse(readFileSync(path, "utf8"));
    const removed = disconnected(store);
    const removal =
      removed?.request_id === j.requestId && removed
        ? join(store.projectRoot, String(removed.folder))
        : null;
    requireState(
      j.directory ===
        (removal ??
          checkout(store)?.directory ??
          (j.setupSource && revisionSource(store, j.setupSource))),
      "Restore the project folder to recover the interrupted save.",
    );
    checkDirectory(store, j.directory);
    const committed = store.db
      .prepare("SELECT 1 FROM receipts WHERE project_id=? AND request_id=?")
      .get(store.projectId, j.requestId);
    if (!committed) {
      for (const dir of j.removed)
        mkdirSync(safePath(j.directory, dir), { recursive: true, mode: 0o700 });
    }
    for (let i = j.entries.length - 1; i >= 0; i--) {
      const entry = j.entries[i]!;
      const temp = safePath(j.directory, scratch(j, i));
      const moved = temp + ".old";
      const target = safePath(j.directory, entry.path);
      const stamp = lstatSync(temp, { throwIfNoEntry: false });
      if (stamp) {
        const output = lstatSync(target, { throwIfNoEntry: false });
        if (
          !committed &&
          output &&
          output.dev === stamp.dev &&
          output.ino === stamp.ino
        ) {
          const current = bytes(j.directory, entry.path);
          if (current && hash(current) === entry.after) unlinkSync(target);
        }
        unlinkSync(temp);
      }
      if (existsSync(moved)) {
        if (!committed && !existsSync(target)) linkSync(moved, target);
        else
          requireState(
            hash(readFileSync(moved)) === entry.before,
            "A file changed during recovery. Inspect " +
              moved +
              " before retrying.",
          );
        unlinkSync(moved);
      }
    }
    if (!committed)
      for (const dir of j.created.toReversed()) removeEmpty(j.directory, dir);
    if (committed && removal) {
      const folders = new Set<string>();
      for (const entry of j.entries)
        for (let dir = dirname(entry.path); dir !== "."; dir = dirname(dir))
          folders.add(dir);
      for (const dir of [...folders].sort((a, b) => b.length - a.length))
        removeEmpty(removal, dir);
    }
    unlinkSync(path);
    if (committed && removal === join(store.projectRoot, ".factory"))
      removeEmpty(store.projectRoot, ".factory");
    return !committed;
  });
}

export function saveTree(
  store: Store,
  requestId: string,
  directory: string,
  disk: Files,
  next: Files,
  revision: string | null,
  setupSource?: string,
) {
  requireState(
    store.db.isTransaction,
    "Saving requires a receipt transaction.",
  );
  requireState(
    revision !== null || (next.size === 0 && disk.has("factory.yaml")),
    "Review the complete factory before deletion.",
  );
  const names = new Set([...disk.keys(), ...next.keys()]);
  if (fingerprint(readTree(store, directory, names)) !== fingerprint(disk))
    throw new CommandError("stale", stale);
  const paths = differences(disk, next);
  const created = new Set<string>(),
    removed = new Set<string>();
  const entries = paths.map((path) => {
    const target = safePath(directory, path);
    const before = disk.get(path);
    const after = next.get(path);
    if (after) {
      let dir = "";
      for (const part of path.split("/").slice(0, -1)) {
        dir = dir ? dir + "/" + part : part;
        if (!existsSync(safePath(directory, dir))) created.add(dir);
      }
    } else if (/\/(SKILL|worker)\.md$/.test(path)) removed.add(dirname(path));
    return {
      path,
      before: before ? hash(before) : null,
      after: after ? hash(after) : null,
      mode: before ? lstatSync(target).mode & 0o777 : 0o600,
    };
  });
  if (paths.length) {
    const j: Journal = {
      setupSource,
      requestId,
      directory,
      nonce: randomUUID(),
      entries,
      created: [...created],
      removed: [...removed],
    };
    const file = journal(store);
    requireState(!existsSync(file), "Finish recovery before saving again.");
    const staging = file + "-" + j.nonce;
    writeFileSync(staging, JSON.stringify(j), {
      mode: 0o600,
      flag: "wx",
      flush: true,
    });
    renameSync(staging, file);
    for (const name of created)
      mkdirSync(safePath(directory, name), { mode: 0o700 });
    for (const [i, name] of paths.entries()) {
      checkDirectory(store, directory);
      const target = safePath(directory, name);
      const before = disk.get(name);
      if (before) {
        if (!bytes(directory, name)?.equals(before))
          throw new CommandError("stale", stale);
        const backup = safePath(directory, scratch(j, i) + ".old");
        renameSync(target, backup);
        if (
          !new Source(directory).capture(scratch(j, i) + ".old").equals(before)
        )
          throw new CommandError("stale", stale);
      }
      const after = next.get(name);
      if (after) publish(j, i, after);
    }
    for (const dir of [...removed].sort((a, b) => b.length - a.length)) {
      removeEmpty(directory, dir);
      if (dir.includes("/skills/")) removeEmpty(directory, dirname(dir));
    }
  }
  checkDirectory(store, directory);
  if (revision === null) {
    requireState(!readTree(store, directory, names).size, stale);
    return;
  }
  requireState(
    resolveFactory(directory, frozenSources(store, setupSource ?? revision))
      .revision === revision,
    "Written files differ from the reviewed revision. Review the factory again.",
  );
}
