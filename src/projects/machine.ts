import type { DatabaseSync } from "node:sqlite";
import { hostname } from "node:os";

const names = new WeakMap<DatabaseSync, string>();

// macOS can rename the host when the network changes. The store keeps the name
// it first used, so projects, capacity and remote links stay on one machine.
// An existing store adopts the name its projects already use.
export function machineName(db: DatabaseSync) {
  const cached = names.get(db);
  if (cached) return cached;
  const read = () =>
    db.prepare("SELECT name FROM machine_identity WHERE id=1").get()?.name;
  if (read() === undefined) {
    const current = hostname();
    const known = db
      .prepare(
        "SELECT machine FROM projects GROUP BY machine ORDER BY machine=? DESC, count(*) DESC LIMIT 1",
      )
      .get(current)?.machine;
    db.prepare("INSERT OR IGNORE INTO machine_identity VALUES(1,?)").run(
      String(known ?? current),
    );
  }
  const name = String(read());
  names.set(db, name);
  return name;
}
