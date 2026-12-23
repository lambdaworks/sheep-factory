import { disconnected } from "../factory/revisions.ts";
import { existsSync, lstatSync } from "node:fs";
import { isAbsolute, join } from "node:path";
import { pendingChanges } from "../activation/service.ts";
import { CommandError } from "../contract.ts";
import { validCheckout } from "./checkout.ts";
import { projects } from "../projects/registry.ts";
import {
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

function activity(store: Store) {
  const project = { root: store.projectRoot, projectId: store.projectId };
  const row = store.db
    .prepare(
      "SELECT counts FROM factory_bindings JOIN project_settings USING(project_id) WHERE project_id=?",
    )
    .get(store.projectId);
  if (!row) return null;
  if (!row.counts) return project;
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

function lookup(home: string, root: string) {
  if (existsSync(home)) {
    try {
      const store = new Store(home, Date.now, root, "observe");
      try {
        const data = activity(store);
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

export function spaceActivity(home: string, folders: unknown) {
  const results = new Map<string, ReturnType<typeof lookup>>();
  return localFolders(folders).map((folder) => {
    try {
      const root = projectRoot(folder);
      if (!results.has(root)) results.set(root, lookup(home, root));
      return results.get(root) ?? null;
    } catch {
      return null;
    }
  });
}
