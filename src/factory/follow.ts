import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { CommandError } from "../contract.ts";
import { hash } from "../digest.ts";
import { git } from "../delivery/git.ts";
import { record } from "../activation/events.ts";
import { switchRevision } from "../activation/service.ts";
import { automationSchedules } from "../machine/automation-schedules.ts";
import { eventTriggers } from "../machine/events.ts";
import { transaction } from "../storage/database.ts";
import type { Store } from "../storage/store.ts";
import { canonical } from "./profile.ts";
import { resolveFactory, type SnapshotManifest } from "./resolve.ts";
import {
  active,
  frozenSources,
  ready,
  registerRevision,
  showSnapshot,
} from "./revisions.ts";
import { differences, readTree } from "./repository.ts";
import { pinned } from "./editor.ts";

export type Pending = {
  commit: string;
  revision: string;
  changes: string[];
  message?: string;
};

export type Follow =
  | { status: "none" }
  | { status: "current"; commit: string }
  | { status: "activated"; commit: string; revision: string }
  | ({ status: "review" } & Pending)
  | { status: "invalid"; commit: string; message: string };

const sensitive: [string, (m: any) => unknown][] = [
  ["write permissions and hooks", (m) => m.execution ?? null],
  ["checks", (m) => m.settings?.checks ?? null],
  ["shared components", (m) => m.components ?? null],
  ["automations", (m) => m.automations ?? null],
  ["webhooks", (m) => m.webhooks ?? null],
  ["repository", (m) => m.repository ?? null],
  [
    "worker roles and harnesses",
    (m) =>
      Object.fromEntries(
        Object.entries(m.workers ?? {}).map(([name, w]: [string, any]) => [
          name,
          { role: w.role, harness: w.harness?.type },
        ]),
      ),
  ],
];

export function trustChanges(
  before: SnapshotManifest,
  after: SnapshotManifest,
) {
  return sensitive
    .filter(([, pick]) => canonical(pick(before)) !== canonical(pick(after)))
    .map(([label]) => label);
}

function row(store: Store) {
  return store.db
    .prepare(
      "SELECT folder,saved,committed,pending FROM factory_checkout WHERE project_id=?",
    )
    .get(store.projectId);
}

export function committedTree(store: Store, commit: string, folder: string) {
  const line = git(store.projectRoot, "ls-tree", "-d", commit, "--", folder);
  const match = /^040000 tree ([0-9a-f]+)\t/.exec(line);
  return match ? match[1]! : null;
}

function resolveCommitted(
  store: Store,
  commit: string,
  folder: string,
  revision: string,
) {
  const dir = mkdtempSync(join(store.root, "commit-"));
  try {
    const archive = execFileSync(
      "/usr/bin/git",
      [
        "-c",
        "core.hooksPath=/dev/null",
        "archive",
        "--format=tar",
        commit,
        "--",
        folder,
      ],
      { cwd: store.projectRoot, maxBuffer: 64 * 1024 * 1024, timeout: 30000 },
    );
    execFileSync("/usr/bin/tar", ["-x", "-f", "-", "-C", dir], {
      input: archive,
      timeout: 30000,
    });
    return resolveFactory(join(dir, folder), frozenSources(store, revision));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function enabledSchedules(store: Store) {
  return store.db
    .prepare("SELECT id,spec FROM schedules WHERE project_id=? AND enabled=1")
    .all(store.projectId)
    .map((r) => ({ id: String(r.id), spec: JSON.parse(String(r.spec)) }));
}

function same(a: Record<string, unknown>, b: Record<string, unknown>) {
  const strip = ({ revision, generation, ...rest }: Record<string, unknown>) =>
    canonical(rest);
  return strip(a) === strip(b);
}

function rebind(
  store: Store,
  schedules: ReturnType<typeof enabledSchedules>,
  grants: ReturnType<typeof eventTriggers>,
) {
  const { activeRevision: revision, generation } = active(store);
  const current = schedules.length ? automationSchedules(store) : [];
  for (const { id, spec } of schedules) {
    let next: Record<string, unknown> | undefined;
    if ("automation" in spec) {
      const found = current.find((r) => r.id === id);
      if (found && !found.issue && same(spec, found.spec)) next = found.spec;
    } else next = { ...spec, revision, generation };
    if (next)
      store.db
        .prepare(
          "UPDATE schedules SET spec=?,enabled=1 WHERE project_id=? AND id=?",
        )
        .run(JSON.stringify(next), store.projectId, id);
  }
  if (!grants.length) return;
  const triggers = eventTriggers(store);
  for (const old of grants) {
    const found = triggers.find((r) => r.id === old.id);
    if (!found || found.issue || !same(old.spec, found.spec)) continue;
    const proof = old.sourceRun
      ? hash(canonical([found.review, old.sourceRun]))
      : found.review;
    store.db
      .prepare(
        "INSERT INTO event_grants(project_id,trigger_id,review,source_run) VALUES(?,?,?,?) ON CONFLICT(project_id,trigger_id) DO UPDATE SET review=excluded.review,source_run=excluded.source_run",
      )
      .run(store.projectId, old.id, proof, old.sourceRun ?? null);
  }
}

function activate(
  store: Store,
  folder: string,
  commit: string,
  tree: string,
  next: ReturnType<typeof resolveFactory>,
) {
  const { activeRevision: base, generation } = active(store);
  const schedules = enabledSchedules(store);
  const grants = eventTriggers(store).filter((r) => r.enabled);
  const now = new Date().toISOString();
  registerRevision(store, next, now);
  store.db
    .prepare(
      "INSERT INTO factory_imports (project_id,revision,source,imported,starter_destination) VALUES (?,?,?,?,NULL)",
    )
    .run(store.projectId, next.revision, join(store.projectRoot, folder), now);
  store.db
    .prepare(
      "UPDATE factory_checkout SET saved=?,unactivated=0,decision=NULL,committed=?,pending=NULL WHERE project_id=?",
    )
    .run(next.revision, tree, store.projectId);
  switchRevision(store, base!, generation, next.revision);
  rebind(store, schedules, grants);
  record(store, {
    kind: "commit",
    proposal: hash(canonical([commit, next.revision])),
    source: commit,
    previous: base!,
    revision: next.revision,
    generation: generation + 1,
  });
}

function localActivation(store: Store, folder: string, revision: string) {
  try {
    const original = pinned(store, revision);
    const disk = readTree(
      store,
      join(store.projectRoot, folder),
      original.keys(),
    );
    return !differences(original, disk).length;
  } catch {
    return false;
  }
}

export function followCommit(
  store: Store,
  head?: string,
  treeOf?: (folder: string) => string | null,
): Follow {
  return transaction(store.db, () => {
    const r = row(store);
    const { activeRevision } = active(store);
    if (!r || !activeRevision) return { status: "none" };
    const folder = String(r.folder);
    const commit = head ?? git(store.projectRoot, "rev-parse", "HEAD");
    const tree = treeOf ? treeOf(folder) : committedTree(store, commit, folder);
    if (!tree) return { status: "none" };
    const pending: Pending | null = r.pending
      ? JSON.parse(String(r.pending))
      : null;
    if (tree === r.committed) {
      if (!pending) return { status: "current", commit };
      if (pending.message)
        return { status: "invalid", commit, message: pending.message };
      if (pending.revision === activeRevision) {
        store.db
          .prepare(
            "UPDATE factory_checkout SET pending=NULL WHERE project_id=?",
          )
          .run(store.projectId);
        return { status: "current", commit };
      }
      return { status: "review", ...pending };
    }
    const mark = (value: Pending | null) =>
      store.db
        .prepare(
          "UPDATE factory_checkout SET committed=?,pending=? WHERE project_id=?",
        )
        .run(tree, value && JSON.stringify(value), store.projectId);
    let next;
    try {
      next = resolveCommitted(store, commit, folder, activeRevision);
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : "The committed factory is invalid.";
      mark({ commit, revision: "", changes: [], message });
      return { status: "invalid", commit, message };
    }
    if (
      next.revision === activeRevision ||
      (r.committed === null && localActivation(store, folder, activeRevision))
    ) {
      mark(null);
      return { status: "current", commit };
    }
    const changes = trustChanges(
      showSnapshot(store, activeRevision).manifest,
      next.manifest,
    );
    if (changes.length) {
      const value = { commit, revision: next.revision, changes };
      registerRevision(store, next, new Date().toISOString());
      store.db
        .prepare(
          "INSERT INTO factory_imports (project_id,revision,source,imported,starter_destination) VALUES (?,?,?,?,NULL)",
        )
        .run(
          store.projectId,
          next.revision,
          join(store.projectRoot, folder),
          new Date().toISOString(),
        );
      mark(value);
      return { status: "review", ...value };
    }
    activate(store, folder, commit, tree, next);
    return { status: "activated", commit, revision: next.revision };
  });
}

export function requireFollowed(store: Store) {
  const result = followCommit(store);
  if (result.status === "review")
    throw new CommandError(
      "stale",
      "Commit " +
        result.commit.slice(0, 7) +
        " changes the factory's " +
        result.changes.join(", ") +
        ". Review it under Factory → History before the next run.",
    );
  if (result.status === "invalid")
    throw new CommandError(
      "invalid",
      "The committed factory in " +
        result.commit.slice(0, 7) +
        " is invalid: " +
        result.message,
    );
  return result;
}

export function resolveDraft(store: Store) {
  const r = row(store);
  const { activeRevision } = active(store);
  if (!r || !activeRevision)
    throw new CommandError("invalid", "Activate a factory first.");
  const directory = join(store.projectRoot, String(r.folder));
  readTree(store, directory, []);
  const draft = resolveFactory(directory, frozenSources(store, activeRevision));
  if (draft.revision === activeRevision) return draft;
  const changes = trustChanges(
    showSnapshot(store, activeRevision).manifest,
    draft.manifest,
  );
  if (changes.length)
    throw new CommandError(
      "invalid",
      "Your uncommitted factory changes its " +
        changes.join(", ") +
        ". Review and activate it, or commit it, before running.",
    );
  return draft;
}
export function draftRevision(store: Store, expected?: string) {
  const draft = resolveDraft(store);
  if (expected && expected !== draft.revision)
    throw new CommandError(
      "stale",
      "Your workflow edits changed. Review the new settings.",
    );
  if (draft.revision === active(store).activeRevision) return draft.revision;
  registerRevision(store, draft, new Date().toISOString());
  if (!ready(store, draft.revision))
    throw new CommandError(
      "invalid",
      "The uncommitted factory needs checks or adapters this Mac lacks.",
    );
  return draft.revision;
}
