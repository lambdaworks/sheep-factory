import { lstatSync, readdirSync, realpathSync } from "node:fs";
import { dirname, join, sep } from "node:path";
import { git, requireState } from "../delivery/git.ts";
import { identity, publishFiles } from "./publication.ts";
import { importFactory } from "./revisions.ts";
import { assertCheckout } from "../projects/identity.ts";
import type { Store } from "../storage/store.ts";
import { resolveFactory } from "./resolve.ts";

// Validate the original spelling before normalizing any path segments. Only
// the default .factory may be absent. A picked directory must already exist.
function folder(store: Store, directory: unknown) {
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
  return { directory, identity: identity(directory) };
}

export function destination(store: Store, directory: unknown) {
  assertCheckout(store);
  const target = folder(store, directory);
  requireState(
    !target.identity || readdirSync(target.directory).length === 0,
    "This folder is not empty. Import an existing factory or choose an empty folder.",
  );
  return target;
}

export function discoverFactories(store: Store) {
  assertCheckout(store);
  const root = store.projectRoot;
  const paths = new Set([".factory/factory.yaml", "factory.yaml"]);
  for (const name of git(
    root,
    "ls-files",
    "--cached",
    "-z",
    "--",
    ":(glob)**/factory.yaml",
  ).split("\0"))
    if (name) paths.add(name);
  const found: string[] = [];
  for (const name of paths) {
    const file = join(root, name);
    const directory = dirname(file);
    try {
      if (directory !== root && !folder(store, directory).identity) continue;
      if (lstatSync(file, { throwIfNoEntry: false })?.isFile())
        found.push(directory);
    } catch {
      // Unsafe, unreadable and missing paths are never offered as imports.
    }
  }
  return found;
}

export function createReviewedFactory(
  store: Store,
  target: ReturnType<typeof destination>,
  resolved: ReturnType<typeof resolveFactory>,
  requestId: string,
) {
  requireState(
    destination(store, target.directory).identity === target.identity,
    "The destination changed. Review the folder again.",
  );
  publishFiles(store, requestId, target, resolved.source.files);
  const saved = resolveFactory(target.directory);
  requireState(
    saved.revision === resolved.revision,
    "The created files differ from the reviewed factory.",
  );
  return importFactory(store, saved, true);
}
