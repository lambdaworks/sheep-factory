import { DatabaseSync } from "node:sqlite";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { join, resolve } from "node:path";
import { hash } from "../digest.ts";
import { readObject, validDigest } from "./artifacts.ts";

const filename = "factory.sqlite";
const migrations = [
  new URL("./schema.sql", import.meta.url),
  new URL("../factory/schema.sql", import.meta.url),
  new URL("../delivery/schema.sql", import.meta.url),
  new URL("../panel/schema.sql", import.meta.url),
  new URL("../quality/schema.sql", import.meta.url),
  new URL("../improve/schema.sql", import.meta.url),
  new URL("../benchmark/schema.sql", import.meta.url),
  new URL("../activation/schema.sql", import.meta.url),
  new URL("../machine/schema.sql", import.meta.url),
  new URL("../improve/generated.sql", import.meta.url),
  new URL("../activation/manual.sql", import.meta.url),
  new URL("../machine/project-destinations.sql", import.meta.url),
  new URL("../machine/runner-queue.sql", import.meta.url),
  new URL("../machine/runner-transmission.sql", import.meta.url),
  new URL("../machine/runner-abandon.sql", import.meta.url),
  new URL("../factory/destination.sql", import.meta.url),
  new URL("../factory/roots.sql", import.meta.url),
  new URL("../factory/drop-roots.sql", import.meta.url),
  new URL("../factory/checkout.sql", import.meta.url),
  new URL("../machine/events.sql", import.meta.url),
  new URL("../projects/machine.sql", import.meta.url),
  new URL("../delivery/entry.sql", import.meta.url),
  new URL("../machine/claim-pid.sql", import.meta.url),
  new URL("../machine/webhooks.sql", import.meta.url),
  new URL("../benchmark/live.sql", import.meta.url),
  new URL("../factory/committed.sql", import.meta.url),
  new URL("../factory/disconnect.sql", import.meta.url),
  new URL("../delivery/queue.sql", import.meta.url),
  new URL("../mcp/mcp.sql", import.meta.url),
  new URL("../mcp/mcp-digests.sql", import.meta.url),
  new URL("../projects/activity.sql", import.meta.url),
];

export function transaction<T>(db: DatabaseSync, work: () => T): T {
  const nested = db.isTransaction;
  db.exec(nested ? "SAVEPOINT mutation" : "BEGIN IMMEDIATE");
  try {
    const value = work();
    db.exec(nested ? "RELEASE mutation" : "COMMIT");
    return value;
  } catch (error) {
    if (db.isTransaction)
      db.exec(nested ? "ROLLBACK TO mutation; RELEASE mutation" : "ROLLBACK");
    throw error;
  }
}

function version(db: DatabaseSync) {
  const value = Number(db.prepare("PRAGMA user_version").get()!.user_version);
  if (value > migrations.length)
    throw Error("Database requires a newer factory");
  return value;
}

function pendingMigrations(db: DatabaseSync) {
  const current = version(db);
  if (
    current >= 13 &&
    current <= 16 &&
    !db
      .prepare(
        "SELECT 1 FROM sqlite_schema WHERE type='table' AND name='runner_queue'",
      )
      .get() &&
    db
      .prepare(
        "SELECT 1 FROM pragma_table_info('factory_imports') WHERE name='starter_destination'",
      )
      .get()
  ) {
    const runners = migrations.slice(12, 15);
    const combined = current + runners.length;
    if (combined > migrations.length)
      throw Error("Database requires a newer factory");
    return [...runners, ...migrations.slice(combined)];
  }
  return migrations.slice(current);
}

function verify(db: DatabaseSync) {
  if (
    db.prepare("PRAGMA integrity_check").get()?.integrity_check !== "ok" ||
    db.prepare("PRAGMA foreign_key_check").get()
  )
    throw Error("Invalid database");
}

function references(db: DatabaseSync) {
  const revisions =
    version(db) >= 2
      ? " UNION SELECT digest FROM factory_files UNION SELECT digest FROM factory_revisions"
      : "";
  return db
    .prepare(
      `SELECT digest FROM artifacts
       UNION SELECT json_extract(entry.value,'$.digest') AS digest
         FROM events, json_each(events.payload,'$.artifacts') AS entry` +
        revisions +
        (version(db) >= 3
          ? ` UNION SELECT digest FROM delivery_evidence
              UNION SELECT evidence.value FROM delivery_events, json_each(delivery_events.snapshot,'$.evidence') AS evidence`
          : ""),
    )
    .all()
    .map((row) => String(row.digest));
}

function copyObjects(db: DatabaseSync, source: string, destination: string) {
  mkdirSync(join(destination, "objects"), { mode: 0o700 });
  for (const digest of references(db)) {
    const bytes = readObject(source, digest);
    writeFileSync(join(destination, "objects", digest), bytes, {
      flag: "wx",
      mode: 0o600,
      flush: true,
    });
    readObject(destination, digest);
  }
}

function snapshot(root: string, destination: string) {
  const path = join(destination, filename);
  const reader = new DatabaseSync(join(root, filename), { readOnly: true });
  try {
    verify(reader);
    reader.prepare("VACUUM INTO ?").run(path);
    copyObjects(reader, root, destination);
    writeFileSync(join(destination, "checksum"), hash(readFileSync(path)), {
      mode: 0o600,
      flush: true,
    });
  } finally {
    reader.close();
  }
}

export function openDatabase(root: string, readOnly = false) {
  const path = join(root, filename);
  if (readOnly) return new DatabaseSync(path, { readOnly: true, timeout: 500 });
  const db = new DatabaseSync(path, { timeout: 5000 });
  try {
    db.exec("PRAGMA foreign_keys=ON; PRAGMA synchronous=FULL");
    if (pendingMigrations(db).length)
      transaction(db, () => {
        const pending = pendingMigrations(db);
        if (!pending.length) return;
        if (version(db) > 0)
          snapshot(root, mkdtempSync(join(root, "pre-migration-")));
        for (const migration of pending)
          db.exec(readFileSync(migration, "utf8"));
        db.exec("PRAGMA user_version=" + migrations.length);
        verify(db);
      });
    return db;
  } catch (error) {
    db.close();
    throw error;
  }
}

export function backup(db: DatabaseSync, root: string, target: string) {
  const destination = resolve(target);
  if (existsSync(destination)) throw Error("Backup target already exists");
  const staging = mkdtempSync(destination + ".tmp-");
  try {
    transaction(db, () => snapshot(root, staging));
    renameSync(staging, destination);
    return { destination };
  } catch (error) {
    rmSync(staging, { recursive: true, force: true });
    throw error;
  }
}

export function restore(source: string, target: string) {
  const destination = resolve(target);
  if (existsSync(destination)) throw Error("Restore needs a new directory");
  const bytes = readFileSync(join(source, filename));
  if (hash(bytes) !== readFileSync(join(source, "checksum"), "utf8"))
    throw Error("Backup checksum mismatch");
  const staging = mkdtempSync(destination + ".tmp-");
  try {
    const path = join(staging, filename);
    writeFileSync(path, bytes, { mode: 0o600, flag: "wx", flush: true });
    const db = new DatabaseSync(path);
    try {
      version(db);
      verify(db);
      copyObjects(db, source, staging);
      db.exec("UPDATE leases SET expires=0");
      if (version(db) >= 20)
        db.exec(
          "DELETE FROM event_grants; UPDATE event_deliveries SET status='rejected',detail='Restored backup.' WHERE status='pending'",
        );
    } finally {
      db.close();
    }
    renameSync(staging, destination);
    return { destination };
  } catch (error) {
    rmSync(staging, { recursive: true, force: true });
    throw error;
  }
}

export function cleanup(db: DatabaseSync, root: string, apply: boolean) {
  return transaction(db, () => {
    const objects = join(root, "objects");
    const keep = new Set(references(db));
    const orphans = existsSync(objects)
      ? readdirSync(objects, { withFileTypes: true })
          .filter(
            (entry) =>
              entry.isFile() &&
              (validDigest.test(entry.name) ||
                /^\.tmp-[a-f0-9-]{36}$/.test(entry.name)) &&
              !keep.has(entry.name),
          )
          .map((entry) => entry.name)
          .sort()
      : [];
    if (apply)
      for (const name of orphans) {
        unlinkSync(join(objects, name));
        db.prepare("INSERT INTO cleanup_log VALUES (?,?)").run(
          new Date().toISOString(),
          name,
        );
      }
    return { applied: apply, orphans };
  });
}
