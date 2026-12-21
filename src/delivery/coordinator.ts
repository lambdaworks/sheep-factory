import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { Store } from "../storage/store.ts";
import { transaction } from "../storage/database.ts";
import { herdrCore } from "../runtime/core.ts";
import { drive } from "./engine.ts";
import { load, type Run } from "./records.ts";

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
    r.root !== store.projectRoot ||
    !r.work.startsWith(store.root + "/delivery-")
  )
    return;
  const child = spawn(
    process.execPath,
    [fileURLToPath(import.meta.url), runId],
    {
      cwd: r.root,
      env: { ...process.env, SHEEP_FACTORY_HOME: store.root },
      stdio: "ignore",
      detached: true,
    },
  );
  child.on("error", () => {}); // The next refresh retries a missing observer.
  child.unref();
}

// One process drives a run at a time. While another live process owns the
// run, `busy` answers instead, so two drivers never race between claim and launch.
export function exclusive(
  store: Store,
  runId: string,
  work: () => Run,
  busy: () => Run = () => load(store, runId),
) {
  const args = [store.projectId, runId];
  register(store, runId);
  const claimed = transaction(store.db, () => {
    if (owner(store, runId)) return false;
    return store.db
      .prepare(
        "UPDATE delivery_coordinators SET pid=? WHERE project_id=? AND run_id=?",
      )
      .run(process.pid, ...args).changes;
  });
  if (!claimed) return busy();
  try {
    return work();
  } finally {
    store.db
      .prepare(
        "UPDATE delivery_coordinators SET pid=NULL WHERE project_id=? AND run_id=? AND pid=?",
      )
      .run(...args, process.pid);
  }
}

function observe(store: Store, runId: string) {
  exclusive(store, runId, () => {
    const current = load(store, runId);
    return ["running", "canceling", "accepting"].includes(current.state)
      ? drive(store, herdrCore(), runId)
      : current;
  });
}

if (import.meta.main) {
  const store = new Store(process.env.SHEEP_FACTORY_HOME!);
  try {
    observe(store, process.argv[2]!);
  } finally {
    store.close();
  }
}
