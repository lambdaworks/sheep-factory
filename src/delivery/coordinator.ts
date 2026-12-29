import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { Store } from "../storage/store.ts";
import { transaction } from "../storage/database.ts";
import { herdrCore } from "../runtime/core.ts";
import { drive } from "./engine.ts";
import { load, type Run } from "./records.ts";
import { admit, waitingProjects } from "./queue.ts";

export function owner(store: Store, runId: string) {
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
  spawnSelf(r.root, store.root, [runId]);
}

function spawnSelf(root: string, home: string, args: string[]) {
  const child = spawn(
    process.execPath,
    [fileURLToPath(import.meta.url), ...args],
    {
      cwd: root,
      env: { ...process.env, SHEEP_FACTORY_HOME: home },
      stdio: "ignore",
      detached: true,
    },
  );
  child.on("error", () => {});
  child.unref();
}

export function startQueued(store: Store, others = true) {
  for (const runId of admit(store)) wake(store, runId);
  if (others)
    for (const root of waitingProjects(store))
      spawnSelf(root, store.root, ["--admit"]);
}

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
  startQueued(store);
}

if (import.meta.main) {
  const store = new Store(process.env.SHEEP_FACTORY_HOME!);
  try {
    if (process.argv[2] === "--admit") startQueued(store, false);
    else observe(store, process.argv[2]!);
  } finally {
    store.close();
  }
}
