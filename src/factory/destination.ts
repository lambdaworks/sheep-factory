import {
  lstatSync,
  readFileSync,
  mkdirSync,
  readdirSync,
  realpathSync,
  rmdirSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { join, sep } from "node:path";
import { CommandError } from "../contract.ts";
import { requireState } from "../delivery/git.ts";
import { assertCheckout } from "../projects/identity.ts";
import type { Store } from "../storage/store.ts";
import { resolveFactory } from "./resolve.ts";
import { importFactory } from "./revisions.ts";

export function starterDestination(store: Store, source: string) {
  const row = store.db
    .prepare(
      "SELECT starter_destination FROM factory_imports WHERE project_id=? AND revision=? ORDER BY rowid DESC LIMIT 1",
    )
    .get(store.projectId, source);
  return typeof row?.starter_destination === "string"
    ? row.starter_destination
    : undefined;
}

// Validate the original spelling before normalizing any path segments. Only
// the default .factory may be absent. A picked directory must already exist.
export function destination(store: Store, directory: unknown) {
  assertCheckout(store);
  const root = store.projectRoot;
  requireState(
    typeof directory === "string" && directory.startsWith(root + sep),
    "Choose an empty folder inside this project.",
  );
  const parts = directory.slice(root.length + 1).split(sep);
  let current = root;
  for (const part of parts) {
    requireState(
      part &&
        part !== "." &&
        part !== ".." &&
        part.toLowerCase() !== ".git" &&
        !/[\\\x00-\x1f]/.test(part),
      "Choose a project folder without path traversal or Git metadata.",
    );
    current = join(current, part);
    const stat = lstatSync(current, { throwIfNoEntry: false });
    if (!stat && current === join(root, ".factory") && current === directory)
      return { directory, identity: null };
    requireState(
      stat?.isDirectory() && realpathSync(current) === current,
      "Select an existing directory without symbolic links.",
    );
    requireState(
      !lstatSync(join(current, ".git"), { throwIfNoEntry: false }),
      "Choose a folder in this checkout, outside nested repositories.",
    );
  }
  requireState(
    readdirSync(directory).length === 0,
    "This folder is not empty. Import an existing factory or choose an empty folder.",
  );
  const stat = lstatSync(directory, { bigint: true });
  return {
    directory,
    identity: [stat.dev, stat.ino, stat.birthtimeNs].join("/"),
  };
}

type Target = ReturnType<typeof destination>;
function sameFolder(path: string, parent: string) {
  requireState(
    lstatSync(parent).isDirectory() &&
      realpathSync(parent) === parent &&
      path.startsWith(parent + sep),
    "The destination changed. Review the folder again.",
  );
}

// Keep the selected directory itself and its permissions. Never overwrite a
// file or recursively remove anything, even when another writer races setup.
export function createReviewedFactory(
  store: Store,
  target: Target,
  resolved: ReturnType<typeof resolveFactory>,
  onRollback: (remove: () => void) => void,
) {
  const { directory, identity } = target;
  const created = new Map<string, { ino: bigint; bytes: Buffer }>();
  const dirs = new Map<string, bigint>();
  function make(path: string) {
    mkdirSync(path, { mode: 0o700 });
    dirs.set(path, lstatSync(path, { bigint: true }).ino);
  }
  onRollback(() => {
    for (const [path, { ino, bytes }] of created) {
      try {
        const stat = lstatSync(path, { bigint: true });
        if (
          stat.isFile() &&
          stat.ino === ino &&
          stat.size === BigInt(bytes.length) &&
          realpathSync(path) === path &&
          readFileSync(path).equals(bytes)
        )
          unlinkSync(path);
      } catch {
        // Leave replaced or edited files untouched.
      }
    }
    for (const [path, ino] of [...dirs].reverse()) {
      try {
        if (
          realpathSync(path) === path &&
          lstatSync(path, { bigint: true }).ino === ino
        )
          rmdirSync(path);
      } catch {
        // The directory is no longer empty or belongs to someone else.
      }
    }
  });
  try {
    requireState(
      destination(store, directory).identity === identity,
      "The destination changed. Review the folder again.",
    );
    if (!identity) make(directory);
    for (const [file, bytes] of resolved.source.files) {
      const segments = file.split("/");
      requireState(
        segments.every(
          (s) => s && s !== "." && s !== ".." && s.toLowerCase() !== ".git",
        ),
        "Invalid factory file path.",
      );
      const name = segments.pop()!;
      let parent = directory;
      for (const part of segments) {
        const path = join(parent, part);
        sameFolder(path, parent);
        if (!dirs.has(path)) make(path);
        parent = path;
      }
      const path = join(parent, name);
      sameFolder(path, parent);
      writeFileSync(path, bytes, { mode: 0o600, flag: "wx", flush: true });
      created.set(path, { ino: lstatSync(path, { bigint: true }).ino, bytes });
    }
    const saved = resolveFactory(directory);
    requireState(
      saved.revision === resolved.revision,
      "The created files differ from the reviewed factory.",
    );
    return importFactory(store, saved, true);
  } catch (error) {
    if (error instanceof CommandError) throw error;
    throw new CommandError(
      "conflict",
      "Could not create the reviewed files. Check the destination and review again.",
    );
  }
}
