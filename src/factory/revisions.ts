import type { Access } from "./shared-source.ts";
import { relative } from "node:path";
import { readObject, writeObject, validDigest } from "../storage/artifacts.ts";
import { transaction } from "../storage/database.ts";
import { hash } from "../digest.ts";
import type { Store } from "../storage/store.ts";
import {
  resolveFactory,
  compatibility,
  type SnapshotManifest,
  type Inspection,
} from "./resolve.ts";
import { checkDirectory } from "./paths.ts";
import { blocking, fail } from "./portable.ts";
import { workflowAdapters, canonical, checkRegistry } from "./profile.ts";

export class RevisionError extends Error {}

export function disconnected(store: Store) {
  return store.db
    .prepare(
      "SELECT generation,folder,request_id,setup_revision FROM factory_disconnects WHERE project_id=?",
    )
    .get(store.projectId);
}

export function active(store: Store) {
  const row = store.db
    .prepare(
      "SELECT revision,generation,folder FROM factory_bindings LEFT JOIN factory_checkout USING(project_id) WHERE project_id=?",
    )
    .get(store.projectId);
  if (row && row.folder === null)
    throw new RevisionError(
      "The active revision has no factory folder in this checkout.",
    );
  return {
    activeRevision: row ? String(row.revision) : null,
    generation: Number(row?.generation ?? 0),
  };
}

function record(store: Store, revision: string) {
  if (
    !validDigest.test(revision) ||
    !store.db
      .prepare(
        "SELECT 1 FROM factory_revisions WHERE project_id=? AND digest=?",
      )
      .get(store.projectId, revision)
  )
    throw new RevisionError("Select an imported revision in this project.");
  try {
    const manifest: SnapshotManifest = JSON.parse(
      readObject(store.root, revision).toString("utf8"),
    );
    for (const file of manifest.files) readObject(store.root, file.digest);
    if (!("inspection" in manifest) && manifest.components) {
      const { pins, effective } = manifest.components;
      for (const file of [...effective, ...pins.flatMap((p) => p.files)])
        readObject(store.root, file.digest);
    }
    return manifest;
  } catch {
    throw new RevisionError(
      "Revision evidence is missing or changed. Restore the original objects before using this revision.",
    );
  }
}

export function frozenSources(store: Store, revision: string): Access {
  const manifest = record(store, revision);
  if ("inspection" in manifest || !manifest.components) return {};
  return {
    frozen: {
      pins: manifest.components.pins,
      read: (digest) => readObject(store.root, digest),
    },
  };
}

export function ready(store: Store, revision: string) {
  try {
    const manifest = record(store, revision);
    if ("inspection" in manifest) return false;
    return (
      canonical(manifest.adapters) ===
        canonical(
          workflowAdapters(
            manifest.blueprint.stages.length,
            !!manifest.blueprint.plan,
            manifest.blueprint.stages.some((s) => s.gateOrder),
            !!manifest.execution,
            !!manifest.components,
            Object.values(manifest.workers).some((w) => "mcp" in w),
            Object.values(manifest.workers).map((w) => w.harness.type),
          ),
        ) &&
      manifest.settings.checks.every(
        (check) => canonical(checkRegistry.get(check.id)) === canonical(check),
      )
    );
  } catch {
    return false;
  }
}

export function starterDestination(store: Store, source: string) {
  const row = store.db
    .prepare(
      "SELECT starter_destination FROM factory_imports WHERE project_id=? AND revision=? ORDER BY rowid DESC LIMIT 1",
    )
    .get(store.projectId, source);
  return typeof row?.starter_destination === "string"
    ? row.starter_destination
    : undefined;
}

export function importDirectory(store: Store, revision: string) {
  const root = revisionSource(store, revision);
  if (typeof root !== "string" || starterDestination(store, revision))
    throw new RevisionError("Select an imported factory inside this checkout.");
  checkDirectory(store, root);
  return root;
}

function select(store: Store, revision: string) {
  const current = active(store);
  if (!current.activeRevision && starterDestination(store, revision))
    throw new RevisionError(
      "Review the starter destination and create the factory before binding.",
    );
  if (current.activeRevision && current.activeRevision !== revision)
    throw new RevisionError(
      "This project is already bound. Import the candidate without switching the active revision.",
    );
  const manifest = record(store, revision);
  if ("inspection" in manifest) fail(blocking(manifest.diagnostics)!);
  if (!ready(store, revision))
    throw new RevisionError(
      "Verify the imported revision and local check identities before binding.",
    );
  if (!current.activeRevision) {
    const directory = importDirectory(store, revision);
    if (
      resolveFactory(directory, frozenSources(store, revision)).revision !==
      revision
    )
      throw new RevisionError(
        "The factory changed on disk. Review the current files before binding.",
      );
    store.db
      .prepare(
        "INSERT INTO factory_checkout(project_id,folder,saved) VALUES(?,?,?)",
      )
      .run(store.projectId, relative(store.projectRoot, directory), revision);
    store.db
      .prepare("INSERT INTO factory_bindings VALUES (?,?,?,?)")
      .run(
        store.projectId,
        revision,
        Number(disconnected(store)?.generation ?? 0) + 1,
        new Date().toISOString(),
      );
    store.db
      .prepare("DELETE FROM factory_disconnects WHERE project_id=?")
      .run(store.projectId);
  }
  return active(store);
}

export function bindFactory(store: Store, revision: string) {
  return transaction(store.db, () => select(store, revision));
}

export function registerRevision(store: Store, input: Inspection, now: string) {
  if (!store.db.isTransaction)
    throw new RevisionError("Register a revision inside a transaction.");
  const { manifest, revision, source } = input,
    p = store.projectId;
  const { activeRevision } = active(store);
  store.db
    .prepare("INSERT OR IGNORE INTO factory_revisions VALUES (?,?,?,?,?,?)")
    .run(
      p,
      revision,
      activeRevision,
      manifest.sourceDigest,
      manifest.upstream.version,
      now,
    );
  for (const { path, digest } of manifest.files) {
    writeObject(store.root, source.files.get(path)!, digest);
    store.db
      .prepare("INSERT OR IGNORE INTO factory_files VALUES (?,?,?,?)")
      .run(p, revision, path, digest);
  }
  if (!("inspection" in manifest) && manifest.components) {
    const insert = store.db.prepare(
      "INSERT OR IGNORE INTO factory_files VALUES (?,?,?,?)",
    );
    const remember = (
      prefix: string,
      files: { path: string; digest: string }[],
    ) => {
      for (const { path, digest } of files) {
        writeObject(store.root, source.objects.get(digest)!, digest);
        insert.run(p, revision, prefix + path, digest);
      }
    };
    for (const pin of manifest.components.pins)
      remember("@shared/" + pin.alias + "/", pin.files);
    remember("@effective/", manifest.components.effective);
  }
  writeObject(store.root, Buffer.from(canonical(manifest)), revision);
}

export function importFactory(
  store: Store,
  input: Inspection,
  bind = false,
  starterDestination: string | null = null,
) {
  const { manifest, revision, source } = input;
  if (bind && "inspection" in manifest) fail(blocking(manifest.diagnostics)!);
  return transaction(store.db, () => {
    const p = store.projectId,
      now = new Date().toISOString();
    const { activeRevision } = active(store);
    if (bind && activeRevision && activeRevision !== revision)
      throw new RevisionError(
        "A different revision is active. Omit --bind to import a candidate.",
      );
    registerRevision(store, input, now);
    store.db
      .prepare(
        "INSERT INTO factory_imports (project_id,revision,source,imported,starter_destination) VALUES (?,?,?,?,?)",
      )
      .run(p, revision, source.root, now, starterDestination);
    if (bind) select(store, revision);
    else if (!activeRevision)
      store.db
        .prepare(
          "UPDATE factory_disconnects SET setup_revision=? WHERE project_id=?",
        )
        .run(revision, p);
    return {
      revision,
      source: source.root,
      ...compatibility(manifest),
      sourceDigest: manifest.sourceDigest,
      ...active(store),
    };
  });
}

export function showSnapshot(store: Store, digest?: string) {
  const binding = active(store);
  const revision = digest ?? binding.activeRevision;
  if (!revision)
    throw new RevisionError(
      "No active revision. Bind a validated import or supply its digest.",
    );
  return { revision, ...binding, manifest: record(store, revision) };
}

export function showFactory(store: Store, digest?: string) {
  const snapshot = showSnapshot(store, digest);
  const { manifest } = snapshot;
  if ("inspection" in manifest) fail(blocking(manifest.diagnostics)!);
  return { ...snapshot, manifest };
}

export function factoryStatus(store: Store) {
  const binding = active(store);
  const latest = store.db
    .prepare(
      "SELECT revision,source,imported FROM factory_imports WHERE project_id=? ORDER BY rowid DESC LIMIT 1",
    )
    .get(store.projectId);
  const revisions = store.db
    .prepare(
      "SELECT digest,source_digest AS sourceDigest,parent,imported FROM factory_revisions WHERE project_id=? ORDER BY rowid DESC",
    )
    .all(store.projectId);
  const files = (revision: string | null) =>
    new Map(
      store.db
        .prepare(
          "SELECT path,digest FROM factory_files WHERE project_id=? AND revision=?",
        )
        .all(store.projectId, revision)
        .map((row) => [String(row.path), String(row.digest)]),
    );
  const a = files(binding.activeRevision),
    b = files(latest ? String(latest.revision) : null);
  const changedFiles = [...new Set([...a.keys(), ...b.keys()])]
    .filter((path) => a.get(path) !== b.get(path))
    .sort();
  return {
    projectId: store.projectId,
    ...binding,
    latest: latest ?? null,
    changedFiles,
    revisions,
  };
}

export function revisionSource(store: Store, revision: string) {
  return (
    store.db
      .prepare(
        "SELECT source FROM factory_imports WHERE project_id=? AND revision=? ORDER BY rowid DESC LIMIT 1",
      )
      .get(store.projectId, revision)?.source ?? null
  );
}

export function listRevisions(store: Store) {
  return store.db
    .prepare(
      `SELECT digest,imported, EXISTS(SELECT 1 FROM factory_imports AS i WHERE i.project_id=r.project_id AND i.revision=r.digest) AS fromImport FROM factory_revisions AS r WHERE project_id=? ORDER BY rowid DESC`,
    )
    .all(store.projectId);
}
