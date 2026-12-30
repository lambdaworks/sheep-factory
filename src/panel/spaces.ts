import { disconnected } from "../factory/revisions.ts";
import { existsSync, lstatSync, realpathSync } from "node:fs";
import { isAbsolute, join } from "node:path";
import { pendingChanges } from "../activation/service.ts";
import { CommandError } from "../contract.ts";
import { validCheckout } from "./checkout.ts";
import { projects } from "../projects/registry.ts";
import {
  mainCheckout,
  owningProject,
  projectIdentity,
  projectRoot,
} from "../projects/identity.ts";
import { Store } from "../storage/store.ts";

const decisionStates = new Set([
  "await_owner",
  "await_gate",
  "inspection",
  "exhausted",
]);

const endedStates = "'reported','accepted','discarded','failed','canceled'";

function runTabs(store: Store, watched: string[]) {
  const open = store.db
    .prepare(
      `SELECT d.run_id AS runId, substr(json_extract(e.snapshot,'$.task.task'),1,80) AS title,
       json_extract(e.snapshot,'$.work') AS worktree
     FROM deliveries d JOIN delivery_events e USING(project_id,run_id,version)
     WHERE d.project_id=? AND d.state NOT IN (${endedStates}) ORDER BY d.rowid`,
    )
    .all(store.projectId)
    .filter((r) => typeof r.worktree === "string" && existsSync(r.worktree));
  const released = watched.length
    ? store.db
        .prepare(
          `SELECT d.run_id AS runId, json_extract(e.snapshot,'$.work') AS worktree,
       json_extract(e.snapshot,'$.cleaned') OR json_extract(e.snapshot,'$.dismissed') IS NOT NULL AS done
     FROM deliveries d JOIN delivery_events e USING(project_id,run_id,version)
     WHERE d.project_id=? AND d.run_id IN (SELECT value FROM json_each(?)) AND d.state IN (${endedStates})`,
        )
        .all(store.projectId, JSON.stringify(watched))
        .filter(
          (r) =>
            r.done || typeof r.worktree !== "string" || !existsSync(r.worktree),
        )
        .map((r) => String(r.runId))
    : [];
  return {
    home: store.root,
    runTabs: open.map((r) => ({
      runId: String(r.runId),
      title: String(r.title ?? "").split("\n")[0] ?? "",
      worktree: String(r.worktree),
    })),
    released,
  };
}

function activity(store: Store, watched: string[]) {
  const project = {
    root: store.projectRoot,
    projectId: store.projectId,
    ...runTabs(store, watched),
  };
  const row = store.db
    .prepare(
      "SELECT s.* FROM factory_bindings JOIN project_settings s USING(project_id) WHERE project_id=?",
    )
    .get(store.projectId);
  if (!row) return null;
  if (!(row.activity ?? row.counts)) return project;
  const runs = store.db
    .prepare(
      `SELECT d.run_id AS runId, d.state, d.version, substr(json_extract(e.snapshot,'$.task.task'),1,80) AS title
     FROM deliveries d JOIN delivery_events e USING(project_id,run_id,version)
     WHERE d.project_id=? AND d.state NOT IN ('reported','accepted','discarded','failed','canceled') ORDER BY d.updated DESC`,
    )
    .all(store.projectId);
  const decisions = runs.filter((r) => decisionStates.has(String(r.state)));
  let changes;
  try {
    changes = pendingChanges(store).map((c) => ({
      ...c,
      title: c.title.slice(0, 80),
    }));
  } catch {
    changes = null;
  }
  return {
    ...project,
    running: runs.length - decisions.length,
    decisions: [...decisions, ...(changes ?? [])],
    ...(changes === null && { changesUnknown: true }),
  };
}

function lookup(home: string, root: string, watched: string[]) {
  if (existsSync(home)) {
    try {
      const store = new Store(home, Date.now, root, "observe");
      try {
        const data = activity(store, watched);
        if (data) return data;
        if (disconnected(store))
          return validCheckout(root, 1500) ? { root, setup: true } : null;
      } finally {
        store.close();
      }
    } catch (error) {
      if (error instanceof CommandError && error.code === "stale") return null;
    }
  }
  if (!existsSync(join(root, ".git"))) return null;
  return [".factory/factory.yaml", "factory.yaml"].some((path) =>
    lstatSync(join(root, path), { throwIfNoEntry: false })?.isFile(),
  )
    ? { root }
    : validCheckout(root, 1500)
      ? { root, setup: true }
      : null;
}

function localFolders(folders: unknown) {
  if (
    !Array.isArray(folders) ||
    !folders.every((path) => typeof path === "string" && isAbsolute(path))
  )
    throw new CommandError("invalid", "Expected absolute local folders.");
  return folders as string[];
}

export function panelProjects(store: Store, folders: unknown) {
  const directory = projects(store);
  const seen = new Set(directory.projects.map((p) => p.root));
  const candidates = [];
  for (const folder of localFolders(folders)) {
    try {
      const root = owningProject(store.db, projectRoot(folder), store.root);
      if (seen.has(root)) continue;
      seen.add(root);
      if (!existsSync(join(root, ".git")) || !validCheckout(root, 1500))
        continue;
      const { key } = projectIdentity(store.db, root);
      candidates.push({
        root,
        projectId: key,
        revision: null,
        available: true,
      });
    } catch {}
  }
  return { ...directory, projects: [...directory.projects, ...candidates] };
}

function watchedRuns(runs: unknown) {
  if (runs === undefined) return [];
  if (
    !Array.isArray(runs) ||
    runs.length > 256 ||
    !runs.every((r) => typeof r === "string" && /^[a-zA-Z0-9_-]{1,64}$/.test(r))
  )
    throw new CommandError("invalid", "Expected run IDs.");
  return runs as string[];
}

function storeCheckout(home: string, root: string) {
  if (!existsSync(home)) return root;
  const store = realpathSync(home);
  return root.startsWith(store + "/delivery-")
    ? (mainCheckout(root) ?? root)
    : root;
}

export function spaceActivity(home: string, request: unknown) {
  const { folders, runs } =
    request && !Array.isArray(request) && typeof request === "object"
      ? (request as { folders?: unknown; runs?: unknown })
      : { folders: request, runs: undefined };
  const watched = watchedRuns(runs);
  const results = new Map<string, ReturnType<typeof lookup>>();
  return localFolders(folders).map((folder) => {
    try {
      const root = storeCheckout(home, projectRoot(folder));
      if (!results.has(root)) results.set(root, lookup(home, root, watched));
      return results.get(root) ?? null;
    } catch {
      return null;
    }
  });
}
