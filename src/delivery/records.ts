import { completed } from "../quality/events.ts";
import { transaction } from "../database.ts";
import { randomUUID } from "node:crypto";
import { readObject, writeObject } from "../artifacts.ts";
import { hash, type Job } from "../jobs.ts";
import { id, CommandError, type Store } from "../store.ts";
import { canonical } from "../factory/profile.ts";
import type { freeze } from "./git.ts";
import type { Stage, Task, Results } from "./protocol.ts";

export type Run = {
  projectId: string;
  runId: string;
  logicalTask?: string;
  retryOf?: string;
  priorBuilds?: number;
  version: number;
  revision: string;
  factoryGeneration?: number;
  attempt: number;
  limit: number;
  root: string;
  work: string;
  workHead: string;
  base: string;
  adapter: "demo" | "codex";
  binary?: string;
  auth?: import("./codex.ts").CodexAdapter["auth"];
  task: Task;
  taskType?: string;
  measurement?: { threshold?: number; rate: number; version: string };
  stage: Stage;
  state:
    | "running"
    | "canceling"
    | "inspection"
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
  summary?: string;
  candidate?: ReturnType<typeof freeze>;
  regression?: Results["regression"];
  check?: Results["check"];
  review?: Results["review"];
  evidence: Record<string, string>;
  gate?: { gateId: string; candidateDigest: string; evidenceDigest: string };
  branch?: string;
  cleaned?: boolean;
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

// All mutations take place under the store writer lock. A late observer cannot
// advance a canceled run or consume the same stage twice.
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
    } catch {
      /* Task scoring is independent of the owner receipt. */
    }
  }
}

export function retain(store: Store, r: Run, key: string, bytes: Buffer) {
  const digest = hash(bytes);
  writeObject(store.root, bytes, digest);
  store.db
    .prepare("INSERT INTO delivery_evidence VALUES (?,?,?,?,?)")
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
      }),
    ),
  };
  r.state = "await_owner";
}

export function verifyEvidence(store: Store, r: Run) {
  const keys = ["scope", "build", "regression", "check", "review", "patch"];
  for (const key of keys) {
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
      }),
    )
  )
    throw new CommandError("conflict", "Stale evidence digest");
}
