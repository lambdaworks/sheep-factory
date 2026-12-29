import { randomUUID } from "node:crypto";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve, sep } from "node:path";
import { isMap, parseDocument } from "yaml";
import { CommandError } from "../contract.ts";
import { requireState } from "../delivery/git.ts";
import { readObject } from "../storage/artifacts.ts";
import type { Store } from "../storage/store.ts";
import type { Access } from "./shared-source.ts";
import { frozenSources, showSnapshot } from "./revisions.ts";
import { FactoryError, mapping, rootFile } from "./source.ts";
import { resolveFactory } from "./resolve.ts";

export type Edit = { path: string; content: string | null };
type Input = Record<string, unknown>;
type Files = Map<string, Buffer>;

export function pinned(store: Store, revision: unknown) {
  requireState(typeof revision === "string", "Choose a stored factory.");
  const { manifest } = showSnapshot(store, revision);
  return new Map(
    manifest.files.map((f) => [f.path, readObject(store.root, f.digest)]),
  );
}

function saved(store: Store) {
  return store.db
    .prepare(
      "SELECT source, token, edits FROM factory_drafts WHERE project_id=?",
    )
    .get(store.projectId);
}

export function draftInfo(store: Store) {
  return (
    store.db
      .prepare("SELECT source, token FROM factory_drafts WHERE project_id=?")
      .get(store.projectId) ?? null
  );
}

export function draftSummary(store: Store) {
  const draft = saved(store);
  if (!draft) return null;
  const stored = JSON.parse(String(draft.edits));
  const edits: Edit[] = Array.isArray(stored) ? stored : stored.edits;
  return {
    source: draft.source,
    changed: edits.map((e) => e.path).sort(),
    unfinished: !!stored.unfinished,
  };
}

function checkToken(store: Store, token: unknown) {
  if ((draftInfo(store)?.token ?? null) !== token)
    throw new CommandError(
      "stale",
      "The saved draft changed. Reopen the saved copy before continuing.",
    );
}

function editable(path: string) {
  return /\.(yaml|yml|md|markdown)$/i.test(path);
}

export function openDraft(store: Store, input: Input) {
  const draft = saved(store);
  const source = draft?.source ?? input.source;
  const files = pinned(store, source);
  const stored = draft ? JSON.parse(String(draft.edits)) : [];
  return {
    projectId: store.projectId,
    source,
    token: draft?.token ?? null,
    files: [...files]
      .filter(([path]) => editable(path))
      .map(([path, bytes]) => ({ path, content: bytes.toString("utf8") })),
    ...(Array.isArray(stored) ? { edits: stored } : stored),
  };
}

export function applyDraft(store: Store, input: Input) {
  checkToken(store, input.token);
  const files = pinned(store, input.source);
  const edits = input.edits as Edit[];
  requireState(Array.isArray(edits), "Supply YAML and Markdown edits.");
  const newWorkers = new Set(
    edits
      .filter(
        (e) =>
          e &&
          typeof e.content === "string" &&
          /^workers\/[a-z0-9][a-z0-9_-]{0,63}\/worker\.md$/.test(e.path),
      )
      .map((e) => e.path),
  );
  const removedWorkers = new Set<string>();
  const seen = new Set<string>();
  for (const e of edits) {
    requireState(
      e && typeof e.path === "string" && !seen.has(e.path) && editable(e.path),
      "Use each editable path once.",
    );
    seen.add(e.path);
    const skill =
      /^(?:workers\/([^/]+)\/)?skills\/([a-z0-9][a-z0-9_-]{0,63})\/SKILL\.md$/.exec(
        e.path,
      );
    const existing = files.has(e.path);
    if (!existing) {
      requireState(
        /^stages\/[a-zA-Z0-9_-]+\.md$/.test(e.path) ||
          /^automations\/[a-z0-9][a-z0-9_-]{0,63}\/automation\.md$/.test(
            e.path,
          ) ||
          newWorkers.has(e.path) ||
          (skill &&
            (!skill[1] ||
              files.has("workers/" + skill[1] + "/worker.md") ||
              newWorkers.has("workers/" + skill[1] + "/worker.md"))),
        "Add a stage prompt, worker, automation or standalone skill.",
      );
      requireState(
        ![...files.keys()].some(
          (p) => p.toLowerCase() === e.path.toLowerCase(),
        ),
        "A file with this name already exists.",
      );
    }
    if (e.content === null) {
      requireState(
        existing &&
          (/^stages\/[a-zA-Z0-9_-]+\.md$/.test(e.path) ||
            /^automations\/[^/]+\/automation\.md$/.test(e.path) ||
            /^workers\/[^/]+\/worker\.md$/.test(e.path) ||
            /^(?:workers\/[^/]+\/)?skills\/[^/]+\/SKILL\.md$/.test(e.path)),
        "Select an existing stage prompt, worker, automation or skill to remove.",
      );
      if (e.path.endsWith("/worker.md"))
        removedWorkers.add(e.path.split("/")[1]!);
      files.delete(e.path);
      continue;
    }
    requireState(
      typeof e.content === "string" &&
        !e.content.includes("\0") &&
        Buffer.byteLength(e.content) <= 1024 * 1024,
      "Use YAML or Markdown files up to 1 MiB.",
    );
    files.set(e.path, Buffer.from(e.content));
  }
  requireState(
    [...files.values()].reduce((n, b) => n + b.length, 0) <= 8 * 1024 * 1024,
    "Keep the factory within 8 MiB.",
  );
  if (removedWorkers.size) {
    const root = parseDocument(files.get(rootFile)!.toString("utf8"), {
      stringKeys: true,
    });
    const blueprint = root.get("blueprint", true);
    requireState(
      isMap(blueprint) && !removedWorkers.has(String(blueprint.get("worker"))),
      "Keep the factory foreman.",
    );
    const stages = blueprint.get("stages", true);
    requireState(
      isMap(stages) &&
        stages.items.every(
          ({ value }) =>
            isMap(value) && !removedWorkers.has(String(value.get("worker"))),
        ),
      "Reassign all stages before removing a worker.",
    );
    for (const name of removedWorkers)
      requireState(
        ![...files.keys()].some((file) =>
          file.startsWith("workers/" + name + "/"),
        ),
        "Remove local worker skills with the worker.",
      );
  }
  return { files, edits };
}

export function discardDraft(store: Store, token: unknown) {
  checkToken(store, token);
  store.db
    .prepare("DELETE FROM factory_drafts WHERE project_id=?")
    .run(store.projectId);
  return { discarded: true };
}

export function saveDraft(store: Store, input: Input, unfinished?: object) {
  const { edits } = applyDraft(store, input);
  const token = randomUUID();
  store.db
    .prepare(
      "INSERT INTO factory_drafts VALUES(?,?,?,?) ON CONFLICT(project_id) DO UPDATE SET token=excluded.token,source=excluded.source,edits=excluded.edits",
    )
    .run(
      store.projectId,
      String(input.source),
      token,
      JSON.stringify(unfinished ? { edits, unfinished } : edits),
    );
  return { token };
}

function diagnostic(error: FactoryError, files: Files) {
  const detail = error.diagnostic;
  let { file, field } = detail;
  if (!files.has(file)) {
    const root = mapping(rootFile, files.get(rootFile)!.toString("utf8")) as {
      blueprint?: { stages?: Record<string, { prompt?: { file?: string } }> };
    };
    for (const [stage, value] of Object.entries(root.blueprint?.stages ?? {}))
      if (value?.prompt?.file === file) {
        file = rootFile;
        field = "/blueprint/stages/" + stage + "/prompt/file";
        break;
      }
  }
  let text = files.get(file)?.toString("utf8").replace(/\r\n?/g, "\n") ?? "";
  const front = /^---[ \t]*\n([\s\S]*?)^---[ \t]*\n/m.exec(text);
  const offset = front?.index === 0 ? 1 : 0;
  if (offset) text = front![1]!;
  const doc = parseDocument(text, { stringKeys: true });
  let line = (doc.errors[0] ?? doc.warnings[0])?.linePos?.[0]?.line;
  const parts = field.split("/").slice(1);
  while (!line && parts.length) {
    const node = doc.getIn(parts, true);
    if (
      node &&
      typeof node === "object" &&
      "range" in node &&
      Array.isArray(node.range)
    )
      line = text.slice(0, node.range[0]).split("\n").length;
    parts.pop();
  }
  return {
    ...detail,
    file,
    field,
    line:
      field === "/body" ? text.split("\n").length + 2 : (line ?? 1) + offset,
    message:
      file === detail.file
        ? detail.message
        : "Missing or invalid reference to " +
          detail.file +
          ". " +
          detail.message,
  };
}

export function compareFiles(before: Files, after: Files) {
  const dir = mkdtempSync(join(tmpdir(), "sheep-diff-"));
  try {
    return diff(dir, before, after);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function diff(dir: string, before: Files, after: Files) {
  const changes = [];
  let size = 0;
  for (const path of [...new Set([...before.keys(), ...after.keys()])].sort()) {
    const left = before.get(path),
      right = after.get(path);
    if (left && right?.equals(left)) continue;
    const a = join(dir, "old"),
      b = join(dir, "new");
    writeFileSync(a, left ?? "");
    writeFileSync(b, right ?? "");
    const result = spawnSync(
      "/usr/bin/diff",
      [
        "-a",
        "-u",
        "-L",
        left ? "a/" + path : "/dev/null",
        "-L",
        right ? "b/" + path : "/dev/null",
        a,
        b,
      ],
      {
        encoding: "utf8",
        timeout: 5000,
        maxBuffer: 2 * 1024 * 1024,
        env: { LC_ALL: "C" },
      },
    );
    requireState(
      (result.status === 1 || result.status === 0) &&
        (size += Buffer.byteLength(result.stdout)) <= 2 * 1024 * 1024,
      "Cannot display the complete diff. Review a smaller change.",
    );
    changes.push({
      path,
      kind: !left ? "Added" : !right ? "Removed" : "Modified",
      patch: result.stdout,
    });
  }
  return changes;
}

export function prepareDraft(store: Store, input: Input, compare = true) {
  const editing = input.mode === "edit";
  requireState(
    editing ||
      (input.mode === "revision" &&
        input.token === null &&
        Array.isArray(input.edits) &&
        !input.edits.length),
    "Choose a draft or a stored revision.",
  );
  const { files, edits } = editing
    ? applyDraft(store, input)
    : { files: pinned(store, input.source), edits: [] };
  return prepareFiles(
    files,
    edits,
    compare ? pinned(store, input.base ?? input.source) : undefined,
    editing ? undefined : input.source,
    frozenSources(store, String(input.source)),
  );
}

export function prepareFiles(
  files: Files,
  edits: Edit[],
  baseline?: Files,
  revision?: unknown,
  access: Access = {},
) {
  const dir = mkdtempSync(join(tmpdir(), "herdr-edit-"));
  try {
    const root = join(dir, "factory");
    for (const [path, bytes] of files) {
      const dest = resolve(root, path);
      requireState(dest.startsWith(root + sep), "Invalid pinned source path.");
      mkdirSync(dirname(dest), { recursive: true, mode: 0o700 });
      writeFileSync(dest, bytes, { flag: "wx", mode: 0o600 });
    }
    const resolved = resolveFactory(root, access);
    for (const e of edits)
      if (e.content !== null && !resolved.source.files.has(e.path))
        throw new FactoryError(
          e.path,
          "/",
          "This edited file is no longer referenced. Restore the reference or revert its edits.",
        );
    if (revision)
      requireState(
        resolved.revision === revision,
        "The stored revision no longer resolves identically.",
      );
    const changes = baseline ? diff(dir, baseline, resolved.source.files) : [];
    return { resolved, changes };
  } catch (error) {
    if (error instanceof FactoryError)
      return { diagnostic: diagnostic(error, files) };
    throw error;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

export function reviewModels(resolved: ReturnType<typeof resolveFactory>) {
  const { blueprint, workers, scorer, scorers } = resolved.manifest;
  return {
    stages: blueprint.stages.map(({ worker, name }) => {
      const { model, reasoningLevel, type } = workers[worker]!.harness;
      return {
        ...(blueprint.stages.length > 3 ? { name } : {}),
        worker,
        ...(type !== "codex" ? { harness: type } : {}),
        model,
        reasoning: reasoningLevel,
      };
    }),
    scorer: scorer && { model: scorer.model },
    scorers: scorers?.map(({ name, model }) => ({ name, model })),
  };
}
