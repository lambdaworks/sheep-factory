import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { Store } from "../store.ts";
import { transaction } from "../database.ts";
import { herdrCore } from "../core.ts";
import { drive } from "../delivery/engine.ts";
import { load } from "../delivery/records.ts";
import { projectRoot } from "../jobs.ts";

function owner(store: Store, runId: string) {
  const row = store.db
    .prepare(
      "SELECT pid FROM delivery_coordinators WHERE project_id=? AND run_id=?",
    )
    .get(store.projectId, runId);
  if (!row?.pid) return false;
  try {
    process.kill(Number(row.pid), 0);
    return true;
  } catch {
    return false;
  }
}

export function register(store: Store, runId: string) {
  store.db
    .prepare("INSERT OR IGNORE INTO delivery_coordinators VALUES(?,?,NULL)")
    .run(store.projectId, runId);
}

export function wake(store: Store, runId: string) {
  const r = load(store, runId);
  if (
    !["running", "canceling", "accepting"].includes(r.state) ||
    owner(store, runId) ||
    r.root !== projectRoot() ||
    !r.work.startsWith(store.root + "/delivery-")
  )
    return;
  const child = spawn(
    process.execPath,
    [fileURLToPath(import.meta.url), runId],
    {
      cwd: r.root,
      env: { ...process.env, HERDR_FACTORY_HOME: store.root },
      stdio: "ignore",
      detached: true,
    },
  );
  child.on("error", () => {}); // The next refresh retries a missing observer.
  child.unref();
}

function observe(store: Store, runId: string) {
  const args = [store.projectId, runId];
  const claimed = transaction(store.db, () => {
    if (owner(store, runId)) return false;
    return store.db
      .prepare(
        "UPDATE delivery_coordinators SET pid=? WHERE project_id=? AND run_id=?",
      )
      .run(process.pid, ...args).changes;
  });
  if (!claimed) return;
  try {
    const current = load(store, runId);
    if (["running", "canceling", "accepting"].includes(current.state))
      drive(store, herdrCore(), runId);
  } finally {
    store.db
      .prepare(
        "UPDATE delivery_coordinators SET pid=NULL WHERE project_id=? AND run_id=? AND pid=?",
      )
      .run(...args, process.pid);
  }
}

if (import.meta.main) {
  const store = new Store(process.env.HERDR_FACTORY_HOME!);
  try {
    observe(store, process.argv[2]!);
  } finally {
    store.close();
  }
}
