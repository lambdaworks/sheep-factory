import { randomUUID } from "node:crypto";
import type { Manifest } from "../factory/resolve.ts";
import type { PlannedStage } from "../factory/blueprint.ts";
import type { Edge } from "../factory/portable.ts";
import { targets } from "../factory/route-validation.ts";
import { requireState } from "./git.ts";
import type { Run } from "./records.ts";
import type { Results } from "./protocol.ts";

type Blueprint = Manifest["blueprint"];
export function named(b: Blueprint, name: string) {
  const item = b.stages.find((s) => s.name === name);
  requireState(
    item && !item.offPath,
    "Unknown or disconnected stage in the recorded path.",
  );
  return item;
}

function roles(b: Blueprint) {
  if (b.plan) return b.plan;
  // Old manifests encode the writer in the reviewed rework destination.
  const gate = b.stages.find((s) => s.gates?.disposition)!;
  requireState(Array.isArray(gate.to), "Missing review routes.");
  return { build: gate.to[0]!.stage, review: gate.name };
}
export function currentStage(b: Blueprint, r: Run) {
  if (r.entry) {
    if (r.entry.stage) return b.stages.find((s) => s.name === r.entry!.stage)!;
    return {
      name: r.entry.worker,
      worker: r.entry.worker,
      mode: "child",
      prompt: "Prepare the requested read-only report.",
      to: "end",
    } as PlannedStage;
  }
  if (r.stage === "route" && r.routing && r.routing.from !== "start")
    return named(b, r.routing.from);
  if (r.stage === "route" && r.routing?.from === "start")
    return {
      name: "start",
      mode: "inline",
      worker: b.worker,
      to: b.start,
      prompt: "",
    } as PlannedStage;
  if (r.cursor) return named(b, r.cursor);
  if (r.stage === "scope" && typeof b.start === "string")
    return named(b, b.start);
  if (r.stage === "analysis") return b.stages[r.analysisIndex!]!;
  const { build, review } = roles(b);
  return named(b, r.stage === "review" ? review : build);
}
export function routeEdges(b: Blueprint, r: Run) {
  const { from, entry } = r.routing!;
  const edges =
    from === "start"
      ? b.start
      : entry
        ? named(b, from).start!.to
        : named(b, from).to;
  requireState(
    Array.isArray(edges),
    "A recorded branch must have ordered conditions.",
  );
  return edges;
}

// A container owns its child session until the validated result is returned.
// A leaf child always gets a fresh session, even when the same worker recurs.
export function claimSession(b: Blueprint, r: Run, stage: PlannedStage) {
  let scope =
    r.stage === "route" && !r.routing!.entry
      ? stage.parent
      : stage.start
        ? stage.name
        : stage.parent;
  const worker =
    r.stage === "route"
      ? scope
        ? named(b, scope).worker
        : b.worker
      : stage.worker;
  while (scope && named(b, scope).mode === "inline")
    scope = named(b, scope).parent;
  const slot =
    r.stage !== "route" && !stage.start && stage.mode === "child"
      ? "leaf"
      : scope
        ? "scope/" + scope
        : "root";
  const previous = slot === "leaf" ? undefined : r.sessions?.[slot];
  r.claimedSession = { slot, worker, ...(previous ?? { key: randomUUID() }) };
  return {
    worker,
    session: { key: r.claimedSession.key, id: r.claimedSession.id },
  };
}
export function confirmSession(
  r: Run,
  item: PlannedStage,
  worker: string,
  id: string,
  summary?: string,
) {
  const { slot, key, id: expected } = r.claimedSession!;
  requireState(
    expected ? expected === id : !r.visits?.some((v) => v.session === id),
    "Worker session identity changed or crossed a child boundary.",
  );
  if (slot !== "leaf") (r.sessions ??= {})[slot] = { key, id };
  const routing = r.stage === "route";
  (r.visits ??= []).push({
    name: routing ? item.name + " · route" : item.name,
    worker,
    session: id,
    attempt: r.attempt,
    mode: routing ? "route" : item.mode,
    parent: item.parent,
    at: new Date().toISOString(),
    ...(!routing
      ? { inputs: item.inputs, outputs: item.outputs, summary }
      : {}),
  });
  delete r.claimedSession;
}

export function visibleReports(r: Run, parent?: string) {
  const offset = parent ? r.frames?.find((f) => f.name === parent)?.offset : 0;
  return r.reports
    ?.slice(offset ?? 0)
    .filter((report) => report.parent === parent);
}
function pause(r: Run, message: string) {
  r.state = "inspection";
  r.routeBlocked = true;
  r.reason = message;
}

// Consume the edge and set the next cursor in the same transaction as the
// completed job. A restart never needs a second call to select a saved edge.
export function follow(
  b: Blueprint,
  r: Run,
  from: string,
  edges: Edge,
  entry = false,
  answer?: Results["route"],
): void {
  delete r.analysisIndex;
  if (Array.isArray(edges) && !answer) {
    r.routing = { from, entry };
    r.stage = "route";
    return;
  }
  let to: string;
  if (typeof edges === "string") to = edges;
  else {
    requireState(
      answer!.matches.length === edges.length && answer!.reason.trim(),
      "Expected one assessment per route with supporting evidence.",
    );
    const selected = answer!.matches.indexOf(true);
    to = edges[selected]?.stage ?? "";
  }
  delete r.routing;
  const log = (r.routeLog ??= []);
  log.push({
    from: entry && from !== "start" ? from + " / start" : from,
    to,
    attempt: r.attempt,
    at: new Date().toISOString(),
    ...(Array.isArray(edges) ? { conditions: edges, ...answer } : {}),
  });
  if (!to)
    return pause(
      r,
      "No condition matched. Inspect the route evidence and correct the workflow before starting again.",
    );
  const attempt = log.filter((l) => l.attempt === r.attempt);
  if (
    attempt.length > 128 ||
    attempt.filter((l) => l.from === log.at(-1)!.from && l.to === to).length > 3
  )
    return pause(
      r,
      "Route limit reached. Inspect the recorded path before starting another run.",
    );
  if (to === "end") {
    const frame = r.frames?.at(-1);
    requireState(
      frame && named(b, from).parent === frame.name,
      "Only an owner decision may finish the root workflow.",
    );
    // The enclosing worker summarizes the scope before returning its result.
    r.cursor = frame.name;
    r.stage = "analysis";
    r.analysisIndex = b.stages.findIndex((s) => s.name === frame.name);
    return;
  }
  const next = named(b, to);
  requireState(
    next.parent ===
      (entry ? (from === "start" ? undefined : from) : named(b, from).parent),
    "Route crossed a scope boundary.",
  );
  r.cursor = to;
  if (next.start) {
    (r.frames ??= []).push({
      name: to,
      offset: r.reports?.length ?? 0,
      answerOffset: r.answers?.length ?? 0,
    });
    return follow(b, r, to, next.start.to, true);
  }
  if (from === "start") {
    r.stage = "scope";
    return;
  }
  const { build, review } = roles(b);
  if (to === review) {
    requireState(
      r.candidate && r.check && r.scope,
      "Review requires independent checks on a frozen candidate.",
    );
    r.stage = "review";
  } else if (to === build) {
    requireState(
      r.scope && !r.candidate,
      "Only the owner may request another patch.",
    );
    r.stage = "build";
  } else {
    requireState(
      !targets(b.start).includes(to),
      "A route cannot expand file authority.",
    );
    r.stage = "analysis";
    r.analysisIndex = b.stages.indexOf(next);
  }
}
