import { machineName } from "./machine.ts";
import { existsSync, realpathSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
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

export function fingerprint(root: string) {
  const file = join(root, ".git");
  const s = statSync(existsSync(file) ? file : root, { bigint: true });
  return [s.dev, s.ino, s.birthtimeNs].join("/");
}

export function registerProject(db: DatabaseSync, root: string) {
  const machine = machineName(db),
    identity = fingerprint(root);
  return transaction(db, () => {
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
