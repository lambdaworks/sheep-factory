import {
  chmodSync,
  constants,
  closeSync,
  fstatSync,
  lstatSync,
  mkdirSync,
  openSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { CommandError } from "../contract.ts";
import { hash } from "../digest.ts";
import { canonical } from "../factory/profile.ts";
import type { Store } from "../storage/store.ts";

function location(store: Store, name: string) {
  const directory = join(store.root, "secrets");
  return {
    directory,
    path: join(directory, hash(canonical([store.projectId, name]))),
  };
}

export function saveSecret(store: Store, name: string, value: Buffer) {
  if (value.length < 16 || value.length > 4096)
    throw new CommandError("invalid", "Use a secret of 16 to 4096 bytes.");
  const { directory, path } = location(store, name);
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  if (!lstatSync(directory).isDirectory())
    throw new CommandError(
      "invalid",
      "Replace the secrets path with a folder.",
    );
  chmodSync(directory, 0o700);
  const staged = path + "." + randomUUID();
  try {
    writeFileSync(staged, value, { flag: "wx", mode: 0o600, flush: true });
    renameSync(staged, path);
  } finally {
    rmSync(staged, { force: true });
  }
}

export function readSecret(store: Store, name: string) {
  let fd;
  try {
    fd = openSync(
      location(store, name).path,
      constants.O_RDONLY | constants.O_NOFOLLOW,
    );
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return;
    throw new CommandError("conflict", "Cannot read the saved webhook secret.");
  }
  try {
    const stat = fstatSync(fd);
    if (!stat.isFile() || stat.mode & 0o077)
      throw new CommandError(
        "conflict",
        "The saved webhook secret must be readable only by you. Save it again.",
      );
    return readFileSync(fd);
  } finally {
    closeSync(fd);
  }
}

export function forgetSecret(store: Store, name: string) {
  rmSync(location(store, name).path, { force: true });
}
