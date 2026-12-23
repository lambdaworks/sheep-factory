import { machineName } from "./machine.ts";
import { existsSync, readFileSync, realpathSync, statSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { transaction } from "../storage/database.ts";
import { hash } from "../digest.ts";
import { CommandError } from "../contract.ts";
import type { Store } from "../storage/store.ts";

export function projectRoot(directory = process.cwd()) {
  const cwd = realpathSync(directory);
  for (let path = cwd; dirname(path) !== path; path = dirname(path)) {
    if (existsSync(join(path, ".git"))) return path;
  }
  return cwd;
}

export function mainCheckout(root: string) {
  try {
    const file = join(root, ".git");
    if (statSync(file).isDirectory()) return null;
    const pointer = /^gitdir: (.+)$/m.exec(readFileSync(file, "utf8"))?.[1];
    if (!pointer) return null;
    const gitdir = resolve(root, pointer.trim());
    const common = resolve(
      gitdir,
      readFileSync(join(gitdir, "commondir"), "utf8").trim(),
    );
    if (basename(common) !== ".git") return null;
    const main = realpathSync(dirname(common));
    return main !== root && statSync(join(main, ".git")).isDirectory()
      ? main
      : null;
  } catch {
    return null;
  }
}

function bound(db: DatabaseSync, root: string) {
  return !!db
    .prepare(
      "SELECT 1 FROM projects JOIN factory_bindings USING(project_id) WHERE machine=? AND root=?",
    )
    .get(machineName(db), root);
}

export function owningProject(db: DatabaseSync, root: string, store: string) {
  const main = mainCheckout(root);
  if (!main) return root;
  if (root.startsWith(store + "/")) return main;
  return bound(db, main) && !bound(db, root) ? main : root;
}

export function fingerprint(root: string) {
  const file = join(root, ".git");
  const s = statSync(existsSync(file) ? file : root, { bigint: true });
  return [s.dev, s.ino, s.birthtimeNs].join("/");
}

export function projectIdentity(db: DatabaseSync, root: string) {
  const machine = machineName(db),
    identity = fingerprint(root);
  const original = hash(JSON.stringify([machine, root]));
  const row = db
    .prepare(
      "SELECT project_id,identity FROM projects LEFT JOIN project_settings USING(project_id) WHERE machine=? AND root=?",
    )
    .get(machine, root);
  if (row?.identity && row.identity !== identity)
    throw new CommandError(
      "stale",
      "This checkout has changed identity. Restore the original checkout or use a new folder.",
    );
  const key = String(
    row?.project_id ??
      (db.prepare("SELECT 1 FROM projects WHERE project_id=?").get(original)
        ? hash(JSON.stringify([original, identity]))
        : original),
  );
  return { key, machine, identity, row };
}

export function registerProject(db: DatabaseSync, root: string) {
  return transaction(db, () => {
    const { key, machine, identity, row } = projectIdentity(db, root);
    if (!row)
      db.prepare("INSERT INTO projects VALUES(?,?,?)").run(key, machine, root);
    if (!row?.identity)
      db.prepare(
        "INSERT INTO project_settings(project_id,identity) VALUES(?,?)",
      ).run(key, identity);
    return key;
  });
}

export function assertCheckout(store: Store) {
  const root = store.projectRoot;
  const current = store.db
    .prepare(
      "SELECT identity FROM projects JOIN project_settings USING(project_id) WHERE project_id=? AND machine=? AND root=?",
    )
    .get(store.projectId, machineName(store.db), root);
  if (!current || current.identity !== fingerprint(root))
    throw new CommandError("stale", "Checkout changed. Reopen this project.");
}
