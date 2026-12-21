import { lstatSync, realpathSync } from "node:fs";
import { join, sep } from "node:path";
import { requireState } from "../delivery/git.ts";
import { assertCheckout } from "../projects/identity.ts";
import type { Store } from "../storage/store.ts";
export function checkDirectory(store: Store, directory: string) {
  assertCheckout(store);
  requireState(
    directory === store.projectRoot ||
      directory.startsWith(store.projectRoot + sep),
    "Select a factory folder inside this checkout. External imports are read-only.",
  );
  if (directory !== store.projectRoot)
    safePath(store.projectRoot, directory.slice(store.projectRoot.length + 1));
  requireState(
    lstatSync(directory, { throwIfNoEntry: false })?.isDirectory() &&
      realpathSync(directory) === directory,
    "Restore the bound factory folder before saving.",
  );
}

export function safePath(directory: string, relative: string) {
  let path = directory;
  for (const part of relative.split("/")) {
    requireState(
      part &&
        part !== "." &&
        part !== ".." &&
        part.toLowerCase() !== ".git" &&
        !/[\x00-\x1f\\]/.test(part),
      "Use a file inside the factory folder.",
    );
    path = join(path, part);
    const stat = lstatSync(path, { throwIfNoEntry: false });
    if (!stat) continue;
    requireState(
      !stat.isSymbolicLink() &&
        realpathSync(path) === path &&
        (!stat.isDirectory() ||
          !lstatSync(join(path, ".git"), { throwIfNoEntry: false })),
      "Remove symbolic links and nested checkouts before saving.",
    );
  }
  return path;
}
