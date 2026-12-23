import { machineName } from "../projects/machine.ts";
import { id, CommandError } from "../contract.ts";
import {
  assertCheckout,
  owningProject,
  projectRoot,
  registerProject,
} from "../projects/identity.ts";
import { active, ready } from "../factory/revisions.ts";
import { randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, realpathSync, existsSync } from "node:fs";
import { join } from "node:path";
import { type DatabaseSync } from "node:sqlite";
import { openDatabase, transaction } from "./database.ts";
import { available, putObject, redact, type Artifact } from "./artifacts.ts";
import { hash } from "../digest.ts";
import { dispatchable, prepareJob, type Job } from "../runtime/jobs.ts";
import type { Outcome, Action } from "../runtime/recover.ts";

export type Mutation = {
  requestId: string;
  runId: string;
  command: "create" | "cancel" | "reconcile";
  expectedVersion?: number;
  action?: Action;
  loseReply?: boolean;
};

type Snapshot = {
  job: Job;
  version: number;
  generation: number;
  outcome: Outcome;
  artifacts: Artifact[];
  started: string;
  unclaimed?: boolean;
  coordinatorId?: string;
  revision?: string;
};

type Lease = {
  owner: string;
  request: Mutation;
  snapshot: Snapshot;
  dispatch: boolean;
};

const lifetime = 30_000;
const finalStates = new Set(["completed", "failed", "canceled"]);

function processAlive(pid: number) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code !== "ESRCH";
  }
}

export class Store {
  db: DatabaseSync;
  readonly root: string;
  readonly projectRoot: string;
  readonly worktree?: string;
  private readonly directoryAtOpen: string;
  projectId: string;
  now: () => number;

  constructor(
    root: string,
    now = Date.now,
    directory = process.cwd(),
    mode?: "observe",
  ) {
    this.directoryAtOpen = realpathSync(directory);
    this.now = now;
    if (!mode) mkdirSync(root, { recursive: true, mode: 0o700 });
    this.root = realpathSync(root);
    this.db = openDatabase(this.root, mode === "observe");
    try {
      if (mode) this.db.exec("BEGIN");
      const checkout = projectRoot(this.directoryAtOpen);
      this.projectRoot = owningProject(this.db, checkout, this.root);
      if (this.projectRoot !== checkout) this.worktree = checkout;
      if (mode) {
        const row = this.db
          .prepare("SELECT project_id FROM projects WHERE root=? AND machine=?")
          .get(this.projectRoot, machineName(this.db));
        if (!row) throw new CommandError("missing", "Unknown project.");
        this.projectId = String(row.project_id);
        assertCheckout(this);
        return;
      }
      this.projectId = registerProject(this.db, this.projectRoot);
    } catch (e) {
      this.db.close();
      throw e;
    }
  }

  close() {
    this.db.close();
  }

  private snapshot(runId: string): Snapshot | undefined {
    const row = this.db
      .prepare("SELECT snapshot FROM runs WHERE project_id=? AND run_id=?")
      .get(this.projectId, id(runId));
    return row && JSON.parse(String(row.snapshot));
  }

  private view(s: Snapshot) {
    const j = s.job;
    return {
      projectId: this.projectId,
      runId: j.requestId,
      executionId: j.executionId,
      directory: j.directory,
      version: s.version,
      ...(s.revision ? { revision: s.revision } : {}),
      ...(j.address ? { address: j.address } : {}),
      ...s.outcome,
      artifacts: s.artifacts.map((a) => ({
        ...a,
        available: available(this.root, a),
      })),
    };
  }

  show(runId: string) {
    const s = this.snapshot(runId);
    if (!s) throw new CommandError("invalid", "Unknown run");
    return this.view(s);
  }

  validate(runId: string) {
    const view = this.show(runId);
    const missing = view.artifacts
      .filter((a) => !a.available)
      .map((a) => a.digest);
    const latest = this.db
      .prepare(
        `SELECT sequence,payload FROM events
      WHERE project_id=? AND run_id=? ORDER BY sequence DESC LIMIT 1`,
      )
      .get(this.projectId, runId);
    const row = this.db
      .prepare(
        "SELECT snapshot,version,state FROM runs WHERE project_id=? AND run_id=?",
      )
      .get(this.projectId, runId);
    const consistent =
      (!view.revision || ready(this, view.revision)) &&
      !!latest &&
      !!row &&
      row.snapshot === latest.payload &&
      row.version === latest.sequence &&
      row.state === view.state;
    return {
      runId,
      version: view.version,
      valid: consistent && missing.length === 0,
      consistent,
      missing,
    };
  }

  list() {
    const runs = this.db
      .prepare(
        "SELECT run_id AS runId,state,version,updated FROM runs WHERE project_id=? ORDER BY updated DESC,run_id",
      )
      .all(this.projectId);
    return { projectId: this.projectId, runs };
  }

  history(runId: string) {
    this.show(runId);
    return this.db
      .prepare(
        `SELECT sequence,type,request_id AS requestId,occurred,
      json_extract(payload,'$.outcome.state') AS state,json_extract(payload,'$.generation') AS generation,
      json_extract(payload,'$.job.address') AS address,json_extract(payload,'$.outcome.reason') AS reason
      FROM events WHERE project_id=? AND run_id=? ORDER BY sequence`,
      )
      .all(this.projectId, runId);
  }

  private project(s: Snapshot, at: string) {
    const p = this.projectId,
      j = s.job,
      r = j.requestId;
    this.db
      .prepare("INSERT OR IGNORE INTO tasks VALUES (?,?,'fixture')")
      .run(p, r);
    this.db
      .prepare(
        `INSERT INTO runs VALUES (?,?,?,?,?,?,?)
      ON CONFLICT(project_id,run_id) DO UPDATE SET version=excluded.version,state=excluded.state,
        snapshot=excluded.snapshot,updated=excluded.updated`,
      )
      .run(p, r, r, s.version, s.outcome.state, JSON.stringify(s), at);
    this.db
      .prepare(
        `INSERT INTO executions VALUES (?,?,?,?,'fixture',1,?,?,?,?,?)
      ON CONFLICT(project_id,run_id) DO UPDATE SET generation=excluded.generation,
        address=excluded.address,outcome=excluded.outcome,updated=excluded.updated`,
      )
      .run(
        p,
        r,
        j.executionId,
        s.generation,
        j.inputDigest,
        j.address ?? null,
        s.outcome.state,
        s.started,
        at,
      );
    if (s.revision)
      this.db
        .prepare("INSERT OR IGNORE INTO run_revisions VALUES (?,?,?)")
        .run(p, r, s.revision);
    for (const a of s.artifacts)
      this.db
        .prepare("INSERT OR IGNORE INTO artifacts VALUES (?,?,?,?,?,?)")
        .run(p, r, a.kind, a.digest, a.size, a.redaction);
  }

  private append(s: Snapshot, type: string, requestId: string) {
    const at = new Date(this.now()).toISOString();
    s.version++;
    this.db
      .prepare("INSERT INTO events VALUES (?,?,?,?,1,?,?,?)")
      .run(
        this.projectId,
        s.job.requestId,
        s.version,
        type,
        requestId,
        at,
        JSON.stringify(s),
      );
    this.project(s, at);
  }

  rebuild() {
    return transaction(this.db, () => {
      const p = this.projectId;
      if (
        this.db
          .prepare("SELECT 1 FROM leases WHERE project_id=? AND expires>?")
          .get(p, this.now())
      )
        throw new CommandError("conflict", "Active leases prevent rebuilding");
      for (const table of [
        "leases",
        "executions",
        "artifacts",
        "runs",
        "tasks",
      ])
        this.db.prepare("DELETE FROM " + table + " WHERE project_id=?").run(p);
      const events = this.db
        .prepare(
          "SELECT * FROM events WHERE project_id=? ORDER BY run_id,sequence",
        )
        .all(p);
      for (const event of events) {
        const s: Snapshot = JSON.parse(String(event.payload));
        if (
          event.schema_version !== 1 ||
          s.job.requestId !== event.run_id ||
          s.version !== event.sequence
        )
          throw Error("Invalid event");
        this.project(s, String(event.occurred));
      }
      this.db
        .prepare(
          `UPDATE deliveries SET (version,state,updated)=(
         SELECT version,json_extract(snapshot,'$.state'),occurred FROM delivery_events e
         WHERE e.project_id=deliveries.project_id AND e.run_id=deliveries.run_id
         ORDER BY version DESC LIMIT 1
      ) WHERE project_id=?`,
        )
        .run(p);
      this.db
        .prepare("DELETE FROM delivery_evidence WHERE project_id=?")
        .run(p);
      this.db
        .prepare(
          `INSERT INTO delivery_evidence
        SELECT DISTINCT project_id,run_id,json_extract(snapshot,'$.attempt'),evidence.key,evidence.value
        FROM delivery_events,json_each(delivery_events.snapshot,'$.evidence') AS evidence
        WHERE project_id=? AND event GLOB '*_completed'
          AND (evidence.key!='scope' OR json_extract(snapshot,'$.attempt')=1)`,
        )
        .run(p);
      return { events: events.length };
    });
  }

  private saveReceipt(requestId: string, result: ReturnType<Store["view"]>) {
    this.db
      .prepare(
        "UPDATE receipts SET response=? WHERE project_id=? AND request_id=?",
      )
      .run(JSON.stringify(result), this.projectId, requestId);
    return result;
  }

  begin(
    request: Mutation,
  ): { lease: Lease } | { result: ReturnType<Store["view"]>; wake?: string } {
    const { runId, requestId, expectedVersion, command } = request;
    id(runId);
    id(requestId);
    const p = this.projectId;
    const payload = hash(JSON.stringify(request, Object.keys(request).sort()));
    return transaction(this.db, () => {
      const receipt = this.db
        .prepare("SELECT * FROM receipts WHERE project_id=? AND request_id=?")
        .get(p, requestId);
      if (receipt && receipt.payload_hash !== payload)
        throw new CommandError(
          "conflict",
          "Request ID reused with changed payload",
        );
      if (receipt?.response)
        return { result: JSON.parse(String(receipt.response)) };
      let s = this.snapshot(runId);
      if (
        !receipt &&
        expectedVersion !== undefined &&
        expectedVersion !== (s?.version ?? 0)
      )
        throw new CommandError("stale", "Run version has changed");
      const old = this.db
        .prepare("SELECT * FROM leases WHERE project_id=? AND run_id=?")
        .get(p, runId);
      if (
        old &&
        Number(old.expires) > this.now() &&
        processAlive(Number(old.pid))
      )
        throw new CommandError(
          "conflict",
          "Another coordinator holds this run",
        );
      this.db
        .prepare("INSERT OR IGNORE INTO receipts VALUES (?,?,?,NULL)")
        .run(p, requestId, payload);
      if (s && finalStates.has(s.outcome.state))
        return { result: this.saveReceipt(requestId, this.view(s)) };

      let dispatch = false;
      if (!s) {
        if (
          command !== "create" &&
          !existsSync(join(this.root, hash(runId) + ".json"))
        )
          throw new CommandError("invalid", "Unknown run");
        const initial = prepareJob(
          this.root,
          runId,
          command === "create",
          this.projectRoot,
          this.directoryAtOpen,
          machineName(this.db),
        );
        dispatch = initial.dispatch;
        const job = initial.job;
        const input = putObject(
          this.root,
          readFileSync(join(job.directory, "input.json")),
          "input",
          job.inputDigest,
        );
        s = {
          job,
          version: 0,
          generation: 0,
          revision: dispatch
            ? (active(this).activeRevision ?? undefined)
            : undefined,
          started: new Date(this.now()).toISOString(),
          artifacts: [input],
          outcome: { state: "pending" },
        };
      }
      if (command === "create" && expectedVersion === 0 && s.version === 0) {
        const wake = randomUUID();
        s.coordinatorId = wake;
        s.unclaimed = dispatch;
        this.append(s, dispatch ? "queued" : "legacy_imported", requestId);
        return { result: this.saveReceipt(requestId, this.view(s)), wake };
      }
      if (s.unclaimed) {
        if (command === "cancel") {
          s.unclaimed = false;
          s.outcome = { state: "canceled" };
          this.append(s, "canceled_before_dispatch", requestId);
          return { result: this.saveReceipt(requestId, this.view(s)) };
        }
        if (
          !dispatchable(this.root, s.job) ||
          !s.artifacts.every((a) => available(this.root, a))
        ) {
          s.outcome = {
            state: "needs_inspection",
            reason: "Unverified launch directory or evidence",
          };
          this.append(s, "dispatch_blocked", requestId);
          return { result: this.saveReceipt(requestId, this.view(s)) };
        }
        dispatch = true;
      }
      if (dispatch && s.revision && !ready(this, s.revision)) {
        s.outcome = {
          state: "needs_inspection",
          reason: "Pinned factory evidence or adapter unavailable",
        };
        this.append(s, "dispatch_blocked", requestId);
        return { result: this.saveReceipt(requestId, this.view(s)) };
      }
      s.unclaimed = false;
      const owner = randomUUID();
      s.generation++;
      const event = dispatch
        ? "dispatch_claimed"
        : s.version === 0
          ? "legacy_imported"
          : command === "cancel"
            ? "cancel_requested"
            : "observer_claimed";
      this.append(s, event, requestId);
      this.db
        .prepare("INSERT OR REPLACE INTO leases VALUES (?,?,?,?,?,?)")
        .run(p, runId, s.generation, owner, process.pid, this.now() + lifetime);
      return { lease: { owner, request, snapshot: s, dispatch } };
    });
  }

  private fence(lease: Lease) {
    const now = this.now();
    const change = this.db
      .prepare(
        `UPDATE leases SET expires=? WHERE project_id=? AND run_id=?
      AND generation=? AND owner=? AND expires>?`,
      )
      .run(
        now + lifetime,
        this.projectId,
        lease.request.runId,
        lease.snapshot.generation,
        lease.owner,
        now,
      );
    if (change.changes !== 1)
      throw new CommandError("stale", "Coordinator lease expired");
  }

  checkpoint(lease: Lease) {
    transaction(this.db, () => {
      this.fence(lease);
      const s = lease.snapshot,
        previous = this.snapshot(lease.request.runId)!;
      if (s.job.address !== previous.job.address)
        this.append(s, "terminal_bound", lease.request.requestId);
      if (s.job.cancelSent !== previous.job.cancelSent)
        this.append(s, "cancel_sent", lease.request.requestId);
    });
  }

  finish(lease: Lease, outcome: Outcome) {
    return transaction(this.db, () => {
      this.fence(lease);
      const { snapshot: s, request } = lease;
      if (outcome.digest) {
        const bytes = readFileSync(join(s.job.directory, "result.json"));
        s.artifacts.push(putObject(this.root, bytes, "result", outcome.digest));
      }
      s.outcome = { ...outcome };
      if (outcome.reason) s.outcome.reason = redact(outcome.reason);
      this.append(s, "observed", request.requestId);
      this.db
        .prepare("DELETE FROM leases WHERE project_id=? AND run_id=?")
        .run(this.projectId, request.runId);
      return this.saveReceipt(request.requestId, this.view(s));
    });
  }
}
