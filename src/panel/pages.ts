import { CommandError, id } from "../contract.ts";
import { payloadObject } from "../machine/event-match.ts";
import {
  pendingChanges,
  review,
  revisionHistory,
} from "../activation/service.ts";
import { configurationSuites } from "../benchmark/plan.ts";
import { listLive } from "../benchmark/live.ts";
import { openEditor } from "../factory/autosave.ts";
import { active } from "../factory/revisions.ts";
import { suggestions } from "../improve/generate.ts";
import { examples, illustration } from "../improve/replay.ts";
import { quality } from "../quality/report.ts";
import type { Store } from "../storage/store.ts";
import { detail } from "./snapshot.ts";

const limit = 8;

export function changesFor(store: Store, evidence?: ReturnType<typeof review>) {
  try {
    return pendingChanges(store, evidence);
  } catch {
    return null;
  }
}

export function improvePage(store: Store, evidence: ReturnType<typeof review>) {
  return {
    ...evidence,
    instructions: suggestions(store),
    configurations: configurationSuites(store),
    live: listLive(store),
    examples: examples(),
    illustration,
  };
}

function optional<T>(read: () => T) {
  try {
    return read();
  } catch {
    return undefined;
  }
}

function parse(option?: string) {
  const input: unknown = JSON.parse(option ?? "null");
  const known = ["improve", "history", "quality", "detail", "details", "draft"];
  if (
    !payloadObject(input) ||
    !Object.keys(input).length ||
    !Object.keys(input).every((key) => known.includes(key))
  )
    throw new CommandError("invalid", "Choose the pages to read.");
  const { details = [] } = input;
  if (!Array.isArray(details) || details.length > limit)
    throw new CommandError("invalid", "Choose up to " + limit + " runs.");
  return { ...input, details: details.map(id) } as Record<string, unknown> & {
    details: string[];
  };
}

export function panelPages(store: Store, option?: string) {
  const input = parse(option);
  const binding = active(store);
  const evidence = input.improve ? review(store) : undefined;
  const result = {
    projectId: store.projectId,
    root: store.projectRoot,
    ...binding,
    ...(evidence && {
      improve: improvePage(store, evidence),
      changes: changesFor(store, evidence),
    }),
    ...(input.history ? { history: revisionHistory(store) } : {}),
    ...(input.quality ? { quality: quality(store, input.quality) } : {}),
    ...(input.detail ? { detail: detail(store, id(input.detail)) } : {}),
    details: input.details.flatMap((run) => {
      const found = optional(() => detail(store, run));
      return found ? [found] : [];
    }),
    draft: input.draft
      ? optional(() => openEditor(store, { source: id(input.draft) }))
      : undefined,
  };
  const current = active(store);
  if (
    current.generation !== binding.generation ||
    current.activeRevision !== binding.activeRevision
  )
    throw new CommandError("stale", "The active factory changed. Read again.");
  return result;
}
