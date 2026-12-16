import { findCodex } from "./codex.ts";
import { bundledModels } from "./isolation.ts";

type Model = { id: string; levels: string[] | null; api: boolean | null };
export type Catalog = {
  source: "bundled" | "missing" | "unavailable";
  models: Model[];
};

export function readModels(value: unknown): Model[] {
  const rows = (value as { models?: unknown } | null)?.models;
  if (!Array.isArray(rows)) return [];
  const found = new Map<string, Model>();
  for (const row of rows) {
    const id = row?.slug;
    if (
      row?.visibility !== "list" ||
      typeof id !== "string" ||
      !/^[A-Za-z0-9][A-Za-z0-9._-]{0,119}$/.test(id) ||
      found.has(id)
    )
      continue;
    const efforts: unknown = row.supported_reasoning_levels;
    const levels =
      Array.isArray(efforts) &&
      efforts.length <= 32 &&
      efforts.every(
        (e) =>
          typeof e?.effort === "string" &&
          /^[a-z][a-z0-9_-]{0,30}$/.test(e.effort),
      )
        ? [...new Set<string>(efforts.map((e) => e.effort))]
        : null;
    found.set(id, {
      id,
      levels,
      api:
        typeof row.supported_in_api === "boolean" ? row.supported_in_api : null,
    });
    if (found.size === 100) break;
  }
  return [...found.values()];
}

export function modelCatalog(root: string, project: string): Catalog {
  try {
    const binary = findCodex(root, project);
    if (!binary) return { source: "missing", models: [] };
    const models = readModels(bundledModels(binary));
    if (models.length) return { source: "bundled", models };
  } catch {
    // Keep diagnostics private, including raw catalog output and CLI errors.
  }
  return { source: "unavailable", models: [] };
}
