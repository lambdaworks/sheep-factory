import { completed } from "../quality/events.ts";
import { transaction } from "../storage/database.ts";
import { randomUUID } from "node:crypto";
import { readObject, writeObject } from "../storage/artifacts.ts";
import { hash } from "../digest.ts";
import { type Job } from "../runtime/jobs.ts";
import { CommandError, id } from "../contract.ts";
import { type Store } from "../storage/store.ts";
import { canonical } from "../factory/profile.ts";
import type { freeze } from "./git.ts";
import type { Stage, Task, Results } from "./protocol.ts";

export type Run = {
  projectId: string;
  runId: string;
  logicalTask?: string;
  retryOf?: string;
  replaces?: string;
  exhausted?: boolean;
  priorBuilds?: number;
  version: number;
  revision: string;
  draftFactory?: boolean;
  factoryGeneration?: number;
  attempt: number;
  limit: number;
  root: string;
  work: string;
  workHead: string;
  base: string;
  adapter: "demo" | "codex" | "workers";
  pins?: import("./harnesses.ts").Pins;
  binary?: string;
  auth?: import("./codex.ts").CodexAdapter["auth"];
  task: Task & { files?: string[] };
  taskType?: string;
  measurement?: { threshold?: number; rate: number; version: string };
  stage: Stage;
  state:
    | "queued"
    | "running"
    | "canceling"
    | "inspection"
    | "await_gate"
    | "reported"
    | "await_owner"
    | "exhausted"
    | "accepting"
    | "accepted"
    | "failed"
    | "canceled"
    | "discarded";
  job?: Job;
  reason?: string;
  feedback?: string;
  decision?: {
    requestId?: string;
    route?: { to: string; reason: string };
    action: string;
    reason: string;
    actor: string;
    reasonKind?: string;
  };
  scope?: Results["scope"];
  analysisIndex?: number;
  cursor?: string;
  routing?: {
    from: string;
    entry: boolean;
    visit?: number;
    condition?: string;
  };
  entry?: import("./entry.ts").Entry;
  pendingGate?: import("./gates.ts").Question;
  answers?: import("./gates.ts").Response[];
  policyEvents?: import("./policy.ts").PolicyEvent[];
  routeBlocked?: boolean;
  routeLog?: {
    from: string;
    to: string;
    attempt: number;
    matches?: boolean[];
    ownerChoice?: boolean;
    conditions?: { stage: string; when: string }[];
    reason?: string;
    at: string;
  }[];
  visits?: {
    name: string;
    worker: string;
    session: string;
    attempt: number;
    parent?: string;
    mode: string;
    at: string;
    inputs?: string;
    outputs?: string;
    summary?: string;
  }[];
  sessions?: Record<string, { key: string; id: string }>;
  frames?: { name: string; offset: number; answerOffset?: number }[];
  claimedSession?: { key: string; id?: string; slot: string; worker: string };
  reports?: {
    index: number;
    name: string;
    summary: string;
    beforeBuild: boolean;
    evidenceKey?: string;
    parent?: string;
  }[];
  artifacts?: import("./artifacts.ts").RunArtifact[];
  summary?: string;
  candidate?: ReturnType<typeof freeze>;
  regression?: Results["regression"];
  check?: Results["check"];
  review?: Results["review"];
  evidence: Record<string, string>;
  gate?: { gateId: string; candidateDigest: string; evidenceDigest: string };
  branch?: string;
  cleaned?: boolean;
  dismissed?: { at: string; kept: boolean };
  closed?: { actor: string; reason: string; at: string };
};

export function load(store: Store, runId: string): Run {
  const row = store.db
    .prepare(
      "SELECT snapshot FROM delivery_events WHERE project_id=? AND run_id=? ORDER BY version DESC LIMIT 1",
    )
    .get(store.projectId, id(runId));
  if (!row) throw new CommandError("invalid", "Unknown delivery");
  return JSON.parse(String(row.snapshot));
}

export function history(store: Store, runId: string) {
  return store.db
    .prepare(
      `SELECT version,event,occurred,json_extract(snapshot,'$.state') AS state,
    json_extract(snapshot,'$.attempt') AS attempt,json_extract(snapshot,'$.stage') AS stage,
    json_extract(snapshot,'$.job.address') AS terminal,json_extract(snapshot,'$.job.executionId') AS executionId,CASE WHEN event LIKE 'owner_%' THEN json_extract(snapshot,'$.decision.action') END AS decision,
    json_extract(snapshot,'$.decision.reason') AS reason,json_extract(snapshot,'$.gate.gateId') AS gateId
    FROM delivery_events WHERE project_id=? AND run_id=? ORDER BY version`,
    )
    .all(store.projectId, id(runId));
}

export function save(store: Store, r: Run, event: string) {
  const p = store.projectId,
    at = new Date().toISOString();
  if (!r.version) {
    store.db
      .prepare("INSERT INTO deliveries VALUES (?,?,?,1,?,?)")
      .run(p, r.runId, r.revision, r.state, at);
  } else {
    const row = store.db
      .prepare(
        "UPDATE deliveries SET version=version+1,state=?,updated=? WHERE project_id=? AND run_id=? AND version=?",
      )
      .run(r.state, at, p, r.runId, r.version);
    if (!row.changes)
      throw new CommandError("stale", "Delivery changed. Refresh the run.");
  }
  r.version++;
  store.db
    .prepare("INSERT INTO delivery_events VALUES (?,?,?,?,?,?)")
    .run(p, r.runId, r.version, event, at, JSON.stringify(r));
  if (event === "branch_retained" || event === "owner_discard") {
    try {
      transaction(store.db, () => completed(store, r));
    } catch {}
  }
}

export function retain(store: Store, r: Run, key: string, bytes: Buffer) {
  const digest = hash(bytes);
  writeObject(store.root, bytes, digest);
  store.db
    .prepare(
      "INSERT INTO delivery_evidence VALUES (?,?,?,?,?) ON CONFLICT(project_id,run_id,attempt,stage) DO UPDATE SET digest=excluded.digest",
    )
    .run(store.projectId, r.runId, r.attempt, key, digest);
  r.evidence[key] = digest;
}

export function openGate(r: Run) {
  r.gate = {
    gateId: randomUUID(),
    candidateDigest: r.candidate!.digest,
    evidenceDigest: hash(
      canonical({
        revision: r.revision,
        attempt: r.attempt,
        objects: r.evidence,
        answers: r.answers,
      }),
    ),
  };
  r.state = "await_owner";
}

export function verifyEvidence(store: Store, r: Run) {
  if (
    (r.policyEvents || r.evidence.policy) &&
    (!r.policyEvents || hash(canonical(r.policyEvents)) !== r.evidence.policy)
  )
    throw new CommandError("conflict", "Changed hook evidence.");
  const keys = ["scope", "build", "check", "review", "patch"];
  if (r.candidate?.tests.length || r.task.files) keys.push("regression");
  for (const report of r.reports ?? [])
    keys.push(report.evidenceKey ?? "analysis-" + report.index);
  for (const key of new Set([...keys, ...Object.keys(r.evidence)])) {
    const digest = r.evidence[key];
    if (!digest)
      throw new CommandError("conflict", "Incomplete review evidence");
    try {
      readObject(store.root, digest);
    } catch {
      throw new CommandError("conflict", "Missing or changed review evidence");
    }
  }
  if (
    r.gate?.evidenceDigest !==
    hash(
      canonical({
        revision: r.revision,
        attempt: r.attempt,
        objects: r.evidence,
        answers: r.answers,
      }),
    )
  )
    throw new CommandError("conflict", "Stale evidence digest");
}

export function listDeliveries(store: Store) {
  return store.db
    .prepare(
      "SELECT run_id AS runId,state,version,updated FROM deliveries WHERE project_id=? ORDER BY updated DESC",
    )
    .all(store.projectId);
}

export function inboxRuns(store: Store) {
  return store.db
    .prepare(
      `SELECT d.run_id AS runId,d.version,d.updated,d.state,d.revision,
   start.occurred AS started,json_extract(e.snapshot,'$.task.task') AS title,
   json_extract(e.snapshot,'$.attempt') AS attempt,json_extract(e.snapshot,'$.stage') AS stage,
   json_extract(e.snapshot,'$.candidate.fileCount') AS fileCount,
   json_extract(e.snapshot,'$.pendingGate.name') AS question,
   json_extract(e.snapshot,'$.pendingGate.stage') AS gateStage,
   json_extract(e.snapshot,'$.branch') AS branch,c.run_id AS managed,
   json_extract(e.snapshot,'$.dismissed') IS NOT NULL AS dismissed,
   json_extract(e.snapshot,'$.dismissed.kept') AS worktreeKept,
   json_extract(e.snapshot,'$.candidate') IS NOT NULL AS hasPatch,
   json_extract(e.snapshot,'$.task') AS taskJson,json_extract(e.snapshot,'$.taskType') AS taskType,
   json_extract(e.snapshot,'$.adapter') AS adapter,json_extract(e.snapshot,'$.reason') AS reason
   FROM deliveries d JOIN delivery_events e USING(project_id,run_id,version)
   JOIN delivery_events start ON start.project_id=d.project_id AND start.run_id=d.run_id AND start.version=1
   LEFT JOIN delivery_coordinators c ON c.project_id=d.project_id AND c.run_id=d.run_id
   WHERE d.project_id=? ORDER BY d.updated DESC`,
    )
    .all(store.projectId);
}
