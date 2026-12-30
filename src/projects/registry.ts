import { machineName } from "./machine.ts";
import { policy } from "../improve/policy.ts";
import { existsSync } from "node:fs";
import { fingerprint } from "./identity.ts";
import { transaction } from "../storage/database.ts";
import { CommandError, id } from "../contract.ts";
import { type Store } from "../storage/store.ts";

function sharedPatterns(store: Store) {
  const rows = store.db
    .prepare(
      `WITH first_choice AS (
 SELECT project_id, e.rowid AS seq,
 json_extract(snapshot,'$.decision.reason') AS reason,
 json_extract(snapshot,'$.decision.reasonKind') AS kind,
 row_number() OVER(PARTITION BY project_id,coalesce(json_extract(snapshot,'$.logicalTask'),run_id) ORDER BY e.rowid) AS attempt
 FROM delivery_events e JOIN project_settings USING(project_id)
 JOIN factory_bindings b USING(project_id) JOIN projects USING(project_id)
 WHERE counts=1 AND machine=? AND json_extract(snapshot,'$.revision')=b.revision
 AND json_extract(snapshot,'$.adapter') IN ('codex','workers') AND event IN ('owner_accept','owner_discard','owner_rework')
 ), recent AS (SELECT *,row_number() OVER(PARTITION BY project_id ORDER BY seq DESC) AS pos FROM first_choice WHERE attempt=1)
 SELECT project_id,reason FROM recent WHERE pos<=100 AND kind='defect' AND reason IS NOT NULL`,
    )
    .all(machineName(store.db));
  const groups = new Map<string, Map<string, number>>();
  for (const row of rows) {
    const { kind } = policy(String(row.reason));
    if (kind === "regression") continue;
    const counts = groups.get(kind) ?? new Map<string, number>();
    const p = String(row.project_id);
    counts.set(p, (counts.get(p) ?? 0) + 1);
    groups.set(kind, counts);
  }
  return [...groups].flatMap(([category, counts]) => {
    const support = [...counts]
      .filter(([, n]) => n >= 10)
      .map(([projectId, count]) => ({ projectId, count }));
    return support.length > 1 ? [{ category, support }] : [];
  });
}
export const workingStates = ["running", "canceling", "accepting"];
const working = "('" + workingStates.join("','") + "')";
export const defaultMachineLimit = 4;
export const defaultProjectLimit = 2;

export function capacity(store: Store) {
  const machine = machineName(store.db);
  const limit = Number(
    store.db
      .prepare("SELECT capacity FROM machine_limits WHERE machine=?")
      .get(machine)?.capacity ?? defaultMachineLimit,
  );
  const used = Number(
    store.db
      .prepare(
        `SELECT count(*) AS n FROM deliveries JOIN projects USING(project_id) WHERE machine=? AND state IN ${working}`,
      )
      .get(machine)?.n,
  );
  return { limit, used, unlimited: limit === 0 };
}

export function projectCapacity(store: Store) {
  const setting = store.db
    .prepare("SELECT parallel FROM project_settings WHERE project_id=?")
    .get(store.projectId)?.parallel;
  const limit =
    setting === null || setting === undefined
      ? defaultProjectLimit
      : Number(setting);
  const used = Number(
    store.db
      .prepare(
        `SELECT count(*) AS n FROM deliveries WHERE project_id=? AND state IN ${working}`,
      )
      .get(store.projectId)?.n,
  );
  return { limit, used, unlimited: limit === 0 };
}

export function hasSlot(store: Store) {
  return [capacity(store), projectCapacity(store)].every(
    (c) => c.unlimited || c.used < c.limit,
  );
}

export function projects(store: Store) {
  const rows = store.db
    .prepare(
      `SELECT p.root, p.project_id AS projectId, b.revision, s.counts, s.activity, s.identity,
 CASE WHEN counts THEN (SELECT count(*) FROM deliveries d WHERE d.project_id=p.project_id) END AS runs,
 CASE WHEN counts THEN (SELECT count(*) FROM deliveries d WHERE d.project_id=p.project_id AND state IN ('inspection','exhausted','await_gate','await_owner')) END AS attention
 FROM projects p LEFT JOIN project_settings s USING(project_id) LEFT JOIN factory_bindings b USING(project_id)
 WHERE machine=? AND (b.revision IS NOT NULL OR p.project_id=?) ORDER BY p.root`,
    )
    .all(machineName(store.db), store.projectId);
  return {
    ...capacity(store),
    project: projectCapacity(store),
    shared: sharedPatterns(store),
    projects: rows.map(({ identity, ...row }) => {
      const root = String(row.root);
      let available = false;
      try {
        available = !identity
          ? existsSync(root)
          : fingerprint(root) === identity;
      } catch {}
      return {
        ...row,
        root,
        runs: row.runs,
        available,
        canRebind:
          !existsSync(root) && identity === fingerprint(store.projectRoot),
      };
    }),
  };
}

export function hasActiveWork({ db }: Store, project: string) {
  return !!db
    .prepare(
      `SELECT 1 FROM deliveries WHERE project_id=? AND state NOT IN ('reported','accepted','discarded','canceled','failed')
 UNION ALL SELECT 1 FROM runs WHERE project_id=? AND state NOT IN ('completed','failed','canceled')
 UNION ALL SELECT 1 FROM benchmark_events e WHERE project_id=? AND kind='plan' AND NOT EXISTS(SELECT 1 FROM benchmark_events t WHERE t.project_id=e.project_id AND t.experiment=e.experiment AND kind IN ('finish','cancel'))
 UNION ALL SELECT 1 FROM live_events e WHERE project_id=? AND kind='plan' AND NOT EXISTS(SELECT 1 FROM live_events t WHERE t.project_id=e.project_id AND t.experiment=e.experiment AND kind IN ('finish','cancel'))`,
    )
    .get(project, project, project, project);
}

function parallelValue(value: string) {
  if (value === "unlimited") return 0;
  return /^([1-9]|[12][0-9]|3[0-2])$/.test(value) ? Number(value) : undefined;
}

export function manage(store: Store, action: string, value: string) {
  const db = store.db;
  return transaction(db, () => {
    if (
      (action === "counts" || action === "activity") &&
      ["on", "off"].includes(value)
    )
      db.prepare(
        `UPDATE project_settings SET ${action}=? WHERE project_id=?`,
      ).run(Number(value === "on"), store.projectId);
    else if (action === "limit" && parallelValue(value) !== undefined)
      db.prepare("INSERT OR REPLACE INTO machine_limits VALUES(?,?)").run(
        machineName(store.db),
        parallelValue(value)!,
      );
    else if (action === "parallel" && parallelValue(value) !== undefined)
      db.prepare(
        "UPDATE project_settings SET parallel=? WHERE project_id=?",
      ).run(parallelValue(value)!, store.projectId);
    else if (action === "rebind") {
      const previous = id(value),
        root = store.projectRoot;
      if (previous === store.projectId) return { projectId: previous, root };
      const prior = db
        .prepare(
          "SELECT root,identity FROM projects JOIN project_settings USING(project_id) WHERE project_id=? AND machine=?",
        )
        .get(previous, machineName(store.db));
      if (
        !prior ||
        existsSync(String(prior.root)) ||
        prior.identity !== fingerprint(root)
      )
        throw new CommandError(
          "conflict",
          "Select the original moved checkout on this machine.",
        );
      if (hasActiveWork(store, previous))
        throw new CommandError(
          "conflict",
          "Close active work before moving a project.",
        );
      for (const table of [
        "factory_revisions",
        "tasks",
        "receipts",
        "schedules",
        "event_grants",
        "event_intake",
        "remote_permissions",
        "runner_queue",
      ])
        if (
          db
            .prepare("SELECT 1 FROM " + table + " WHERE project_id=?")
            .get(store.projectId)
        )
          throw new CommandError(
            "conflict",
            "Rebind before creating new project history.",
          );
      db.prepare("DELETE FROM projects WHERE project_id=?").run(
        store.projectId,
      );
      db.prepare("UPDATE projects SET root=? WHERE project_id=?").run(
        root,
        previous,
      );
      db.prepare("UPDATE schedules SET enabled=0 WHERE project_id=?").run(
        previous,
      );
      db.prepare(
        "UPDATE occurrences SET status='disabled' WHERE project_id=? AND status='pending'",
      ).run(previous);
      db.prepare("DELETE FROM event_grants WHERE project_id=?").run(previous);
      db.prepare(
        "UPDATE event_deliveries SET status='rejected',detail='Checkout moved.' WHERE project_id=? AND status='pending'",
      ).run(previous);
      db.prepare("DELETE FROM remote_permissions WHERE project_id=?").run(
        previous,
      );
      store.projectId = previous;
      return { projectId: previous, root };
    } else
      throw new CommandError(
        "invalid",
        "Use projects list, activity on|off, counts on|off, limit 1–32|unlimited, parallel 1–32|unlimited or rebind PROJECT_ID.",
      );
    return projects(store);
  });
}
