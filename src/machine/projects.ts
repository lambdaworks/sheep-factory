import { policy } from "../improve/policy.ts";
import { hostname } from "node:os";
import { existsSync, statSync } from "node:fs";
import { join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { transaction } from "../database.ts";
import { hash, projectRoot } from "../jobs.ts";
import { CommandError, id, type Store } from "../store.ts";

function fingerprint(root: string) {
  const file = join(root, ".git");
  const s = statSync(existsSync(file) ? file : root, { bigint: true });
  return [s.dev, s.ino, s.birthtimeNs].join("/");
}

export function registerProject(db: DatabaseSync) {
  const machine = hostname(),
    root = projectRoot(),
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
  const root = projectRoot();
  const current = store.db
    .prepare(
      "SELECT identity FROM projects JOIN project_settings USING(project_id) WHERE project_id=? AND machine=? AND root=?",
    )
    .get(store.projectId, hostname(), root);
  if (!current || current.identity !== fingerprint(root))
    throw new CommandError("stale", "Checkout changed. Reopen this project.");
}

// A machine summary releases only fixed categories, never owner text or task IDs.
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
 AND json_extract(snapshot,'$.adapter')='codex' AND event IN ('owner_accept','owner_discard','owner_rework')
 ), recent AS (SELECT *,row_number() OVER(PARTITION BY project_id ORDER BY seq DESC) AS pos FROM first_choice WHERE attempt=1)
 SELECT project_id,reason FROM recent WHERE pos<=100 AND kind='defect' AND reason IS NOT NULL`,
    )
    .all(hostname());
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
export function capacity(store: Store) {
  const machine = hostname();
  const limit = Number(
    store.db
      .prepare("SELECT capacity FROM machine_limits WHERE machine=?")
      .get(machine)?.capacity ?? 2,
  );
  const used = Number(
    store.db
      .prepare(
        "SELECT count(*) AS n FROM deliveries JOIN projects USING(project_id) WHERE machine=? AND state NOT IN ('accepted','discarded','failed','canceled')",
      )
      .get(machine)?.n,
  );
  return { limit, used };
}

export function projects(store: Store) {
  const rows = store.db
    .prepare(
      `SELECT p.root, p.project_id AS projectId, b.revision, s.counts, s.identity,
 CASE WHEN counts THEN (SELECT count(*) FROM deliveries d WHERE d.project_id=p.project_id) END AS runs,
 CASE WHEN counts THEN (SELECT count(*) FROM deliveries d WHERE d.project_id=p.project_id AND state IN ('inspection','exhausted','await_owner')) END AS attention
 FROM projects p LEFT JOIN project_settings s USING(project_id) LEFT JOIN factory_bindings b USING(project_id)
 WHERE machine=? AND (b.revision IS NOT NULL OR p.project_id=?) ORDER BY p.root`,
    )
    .all(hostname(), store.projectId);
  return {
    ...capacity(store),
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
        runs: row.runs,
        available,
        canRebind: !existsSync(root) && identity === fingerprint(projectRoot()),
      };
    }),
  };
}

export function manage(store: Store, action: string, value: string) {
  const db = store.db;
  return transaction(db, () => {
    if (action === "counts" && ["on", "off"].includes(value))
      db.prepare("UPDATE project_settings SET counts=? WHERE project_id=?").run(
        Number(value === "on"),
        store.projectId,
      );
    else if (action === "limit" && /^([1-9]|[12][0-9]|3[0-2])$/.test(value))
      db.prepare("INSERT OR REPLACE INTO machine_limits VALUES(?,?)").run(
        hostname(),
        Number(value),
      );
    else if (action === "rebind") {
      const previous = id(value),
        root = projectRoot();
      if (previous === store.projectId) return { projectId: previous, root };
      const prior = db
        .prepare(
          "SELECT root,identity FROM projects JOIN project_settings USING(project_id) WHERE project_id=? AND machine=?",
        )
        .get(previous, hostname());
      if (
        !prior ||
        existsSync(String(prior.root)) ||
        prior.identity !== fingerprint(root)
      )
        throw new CommandError(
          "conflict",
          "Select the original moved checkout on this machine.",
        );
      const busy = db
        .prepare(
          `SELECT 1 FROM deliveries WHERE project_id=? AND state NOT IN ('accepted','discarded','canceled','failed')
 UNION ALL SELECT 1 FROM runs WHERE project_id=? AND state NOT IN ('completed','failed','canceled')
 UNION ALL SELECT 1 FROM benchmark_events e WHERE project_id=? AND kind='plan' AND NOT EXISTS(SELECT 1 FROM benchmark_events t WHERE t.project_id=e.project_id AND t.experiment=e.experiment AND kind IN ('finish','cancel'))`,
        )
        .get(previous, previous, previous);
      if (busy)
        throw new CommandError(
          "conflict",
          "Close active work before moving a project.",
        );
      for (const table of [
        "factory_revisions",
        "tasks",
        "receipts",
        "schedules",
        "remote_permissions",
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
      db.prepare("DELETE FROM remote_permissions WHERE project_id=?").run(
        previous,
      );
      store.projectId = previous;
      return { projectId: previous, root };
    } else
      throw new CommandError(
        "invalid",
        "Use projects list, counts on|off, limit 1–32 or rebind PROJECT_ID.",
      );
    return projects(store);
  });
}
