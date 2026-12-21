import { randomUUID } from "node:crypto";
import {
  appendFileSync,
  closeSync,
  openSync,
  fsyncSync,
  fstatSync,
  existsSync,
  linkSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  realpathSync,
  rmdirSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { join, sep } from "node:path";
import { CommandError } from "../contract.ts";
import { requireState } from "../delivery/git.ts";
import { hash } from "../digest.ts";
import { assertCheckout } from "../projects/identity.ts";
import { transaction } from "../storage/database.ts";
import type { Store } from "../storage/store.ts";

const journal = (store: Store) =>
  join(store.root, "publication-" + store.projectId);
type Entry = { path: string; identity: string; digest?: string };
export function identity(path: string) {
  const stat = lstatSync(path, { bigint: true });
  return [stat.dev, stat.ino, stat.birthtimeNs].join("/");
}

function remove(entry: Entry, scratch = false) {
  const { path, digest } = entry;
  try {
    if (realpathSync(path) !== path || identity(path) !== entry.identity)
      return;
    const stat = lstatSync(path);
    if (!digest && stat.isDirectory()) rmdirSync(path);
    else if (
      digest &&
      stat.isFile() &&
      stat.size <= 1024 * 1024 &&
      (scratch || hash(readFileSync(path)) === digest)
    )
      unlinkSync(path);
  } catch (error) {
    // Missing, moved or now occupied by the owner.
    if (
      !["ENOENT", "ENOTEMPTY", "ENOTDIR", "ELOOP"].includes(
        String((error as NodeJS.ErrnoException).code),
      )
    )
      throw error;
  }
}

// The journal survives SQLite rollback. Take the same writer lock as the
// receipt, so a concurrent reader never undoes an in-flight publication.
export function recoverPublication(store: Store) {
  const file = journal(store);
  if (!existsSync(file)) return;
  transaction(store.db, () => {
    if (!existsSync(file)) return;
    assertCheckout(store);
    const lines = readFileSync(file, "utf8").split("\n");
    // A torn final append cannot have published its link yet.
    lines.pop();
    const header = lines.shift();
    if (header) {
      const { requestId, directory, temporary } = JSON.parse(header);
      const committed = store.db
        .prepare("SELECT 1 FROM receipts WHERE project_id=? AND request_id=?")
        .get(store.projectId, requestId);
      if (!committed) {
        requireState(
          directory.startsWith(store.projectRoot + sep) &&
            temporary.startsWith(directory + sep) &&
            /^\.sheep-[a-f0-9-]{36}$/.test(
              temporary.slice(directory.length + 1),
            ) &&
            !directory
              .split(sep)
              .some((p: string) => p === ".." || p.toLowerCase() === ".git"),
          "Check the interrupted factory destination.",
        );
        for (const line of lines.reverse()) {
          const entry: Entry = JSON.parse(line);
          requireState(
            entry.path === directory || entry.path.startsWith(directory + sep),
            "Invalid recovery path.",
          );
          if (entry.digest) remove({ ...entry, path: temporary }, true);
          remove(entry);
        }
      }
    }
    unlinkSync(file);
  });
}

export function publishFiles(
  store: Store,
  requestId: string,
  target: { directory: string; identity: string | null },
  files: Map<string, Buffer>,
) {
  requireState(
    store.db.isTransaction,
    "Publishing requires a receipt transaction.",
  );
  recoverPublication(store);
  const file = journal(store);
  const { directory } = target;
  const temporary = join(directory, ".sheep-" + randomUUID());
  const dirs = new Map<string, string>();
  function record(entry: Entry) {
    appendFileSync(file, JSON.stringify(entry) + "\n", { flush: true });
  }
  function make(path: string) {
    mkdirSync(path, { mode: 0o700 });
    const key = identity(path);
    dirs.set(path, key);
    record({ path, identity: key });
  }
  function check(path: string) {
    requireState(
      realpathSync(path) === path && identity(path) === dirs.get(path),
      "The destination changed. Review the folder again.",
    );
  }
  try {
    writeFileSync(
      file,
      JSON.stringify({ requestId, directory, temporary }) + "\n",
      { mode: 0o600, flag: "wx", flush: true },
    );
    if (!target.identity) make(directory);
    else dirs.set(directory, target.identity);
    for (const [name, bytes] of files) {
      const parts = name.split("/");
      requireState(
        parts.every(
          (p) =>
            p &&
            p !== "." &&
            p !== ".." &&
            p.toLowerCase() !== ".git" &&
            !p.includes("\\"),
        ),
        "Invalid factory file path.",
      );
      const leaf = parts.pop()!;
      let parent = directory;
      for (const part of parts) {
        check(parent);
        parent = join(parent, part);
        if (!dirs.has(parent)) make(parent);
      }
      const path = join(parent, leaf);
      check(directory);
      const fd = openSync(temporary, "wx", 0o600);
      let key;
      try {
        const stat = fstatSync(fd, { bigint: true });
        key = [stat.dev, stat.ino, stat.birthtimeNs].join("/");
        record({ path, identity: key, digest: hash(bytes) });
        writeFileSync(fd, bytes);
        fsyncSync(fd);
      } finally {
        closeSync(fd);
      }
      // Publish only a complete file. link fails if another writer claimed
      // the final name, and the journal already identifies our inode.
      check(directory);
      requireState(identity(temporary) === key, "The temporary file changed.");
      check(parent);
      linkSync(temporary, path);
      unlinkSync(temporary);
    }
    let entries = 0;
    for (const path of dirs.keys()) {
      check(path);
      entries += readdirSync(path).length;
    }
    requireState(
      entries === files.size + dirs.size - 1,
      "The destination changed. Review the folder again.",
    );
  } catch (error) {
    if (error instanceof CommandError) throw error;
    throw new CommandError(
      "conflict",
      "Could not create the reviewed files. Check the destination and review again.",
    );
  }
}
