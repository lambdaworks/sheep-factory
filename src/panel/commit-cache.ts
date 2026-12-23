import {
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import type { Store } from "../storage/store.ts";

type Entries = Record<string, unknown>;

function load(path: string, commit: string): Entries {
  try {
    const saved = JSON.parse(readFileSync(path, "utf8"));
    if (saved?.commit === commit && saved.entries) return saved.entries;
  } catch {}
  return {};
}

function save(directory: string, path: string, value: object) {
  const draft = path + "." + randomUUID();
  try {
    mkdirSync(directory, { recursive: true, mode: 0o700 });
    writeFileSync(draft, JSON.stringify(value), { mode: 0o600, flag: "wx" });
    renameSync(draft, path);
  } catch {
    rmSync(draft, { force: true });
  }
}

export function commitCache(store: Store, commit: string) {
  const directory = join(store.root, "commit-cache");
  const path = join(directory, store.projectId + ".json");
  const entries = load(path, commit);
  return <T>(name: string, read: () => T): T => {
    if (Object.hasOwn(entries, name)) return entries[name] as T;
    const value = read();
    entries[name] = value;
    save(directory, path, { commit, entries });
    return value;
  };
}
