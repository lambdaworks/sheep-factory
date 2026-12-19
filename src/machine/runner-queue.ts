import { hostname } from "node:os";
import { isAbsolute } from "node:path";
import { CommandError, id } from "../contract.ts";
import { git, requireState } from "../delivery/git.ts";
import { checkDescription } from "../delivery/intake.ts";
import type { Task } from "../delivery/protocol.ts";
import { active } from "../factory/revisions.ts";
import { canonical } from "../factory/profile.ts";
import type { Core } from "../runtime/core.ts";
import { transaction } from "../storage/database.ts";
import { validateRequest } from "../storage/receipts.ts";
import type { Store } from "../storage/store.ts";
import {
  destinations,
  linkDestination,
  remote,
  ssh,
  type Transport,
} from "./remote.ts";
import { herdrMachines } from "./herdr-machines.ts";

type Snapshot = ReturnType<typeof destinations>[number]["snapshot"];
type Assignment = { name: string; projectId: string; identity: string };
type Request = Record<string, unknown>;

function rows(store: Store) {
  return store.db
    .prepare(
      "SELECT * FROM runner_queue WHERE project_id=? ORDER BY updated DESC,request_id",
    )
    .all(store.projectId);
}

function projected(row: ReturnType<typeof rows>[number]) {
  return {
    requestId: String(row.request_id),
    runId: String(row.run_id),
    choice: row.choice as string | null,
    assignment: row.assignment
      ? (JSON.parse(String(row.assignment)) as Assignment)
      : null,
    receipt: row.receipt
      ? (JSON.parse(String(row.receipt)) as { state: string; version: number })
      : null,
  };
}

export function runnerQueue(store: Store) {
  return rows(store).map(projected);
}

export function cancelQueuedRunner(store: Store, input: Request) {
  validateRequest(store, input);
  const requestId = id(input.queuedRequestId);
  return transaction(store.db, () => {
    const row = store.db
      .prepare("SELECT * FROM runner_queue WHERE project_id=? AND request_id=?")
      .get(store.projectId, requestId);
    requireState(
      row && !row.assignment,
      "The delivery has already been assigned. Open the run to cancel it on the runner.",
    );
    const result = { runId: String(row.run_id), state: "canceled", version: 0 };
    update(store, "receipt", requestId, result);
    return result;
  });
}

export function linkedRunners(store: Store) {
  return destinations(store).filter((entry) => entry.linked);
}

export function configureRunner(
  store: Store,
  core: Core,
  data: Request,
  transport = ssh,
  inventory = herdrMachines,
) {
  validateRequest(store, data);
  const name = id(data.name);
  const identity = id(data.identity);
  const projectId = id(data.destinationProject);
  const profile = inventory().find(
    (machine) => machine.id === data.machine && machine.enabled,
  );
  requireState(profile, "Select an enabled Herdr machine.");
  const bridge = data.bridge;
  requireState(
    typeof bridge === "string" && bridge !== profile.target,
    "Enter the dedicated SSH alias for the Factory bridge.",
  );
  const checkout = data.checkout;
  requireState(
    typeof checkout === "string" &&
      isAbsolute(checkout) &&
      checkout.length <= 4096,
    "Enter the absolute checkout path.",
  );
  const existing = destinations(store).find((entry) => entry.name === name);
  if (existing)
    requireState(
      existing.projectId === projectId &&
        existing.snapshot.identity === identity &&
        existing.target === bridge,
      "Choose a new name for this runner.",
    );
  const verify: Transport = (target, message) => {
    const reply = transport(target, message);
    requireState(
      reply?.runner?.path === checkout && reply.capabilities?.includes("start"),
      "Runner checkout or start permission does not match.",
    );
    return reply;
  };
  if (existing)
    remote(store, core, ["status", name], verify, undefined, {
      projectId,
      identity,
    });
  else
    remote(store, core, ["enroll", name, bridge, projectId, identity], verify);
  return transaction(store.db, () => {
    const link = store.db
      .prepare(
        `SELECT l.name FROM project_destinations l JOIN destinations d USING(machine,name)
       WHERE l.project_id=? AND l.machine=? AND l.name=? AND d.project=? AND d.identity=?`,
      )
      .get(store.projectId, hostname(), name, projectId, identity);
    if (!link) linkDestination(store, name, projectId, identity);
    store.db
      .prepare(
        "UPDATE project_destinations SET herdr_id=?,herdr_target=?,checkout=? WHERE project_id=? AND machine=? AND name=?",
      )
      .run(
        profile.id,
        profile.target,
        checkout,
        store.projectId,
        hostname(),
        name,
      );
    return { linked: name };
  });
}

function enabled(
  entry: ReturnType<typeof linkedRunners>[number],
  machines: ReturnType<typeof herdrMachines>,
) {
  return (
    !entry.herdrId ||
    machines.some(
      (machine) =>
        machine.id === entry.herdrId &&
        machine.enabled &&
        machine.target === entry.herdrTarget,
    )
  );
}

function requireLink(store: Store, assignment: Assignment) {
  requireState(
    store.db
      .prepare(
        `SELECT 1 FROM destinations d JOIN project_destinations l USING(machine,name)
       WHERE l.project_id=? AND d.machine=? AND d.name=? AND d.project=? AND d.identity=?`,
      )
      .get(
        store.projectId,
        hostname(),
        assignment.name,
        assignment.projectId,
        assignment.identity,
      ),
    "Runner enrollment changed. Reopen Machines.",
  );
  const entry = linkedRunners(store).find(
    ({ name }) => name === assignment.name,
  );
  requireState(
    entry && enabled(entry, entry.herdrId ? herdrMachines() : []),
    "Herdr runner is disabled, missing or changed.",
  );
  return entry;
}

function compatible(snapshot: Snapshot, request: Request) {
  return (
    !snapshot.stale &&
    snapshot.capabilities.includes("start") &&
    snapshot.runner?.adapters?.includes(request.adapter) &&
    snapshot.revision === request.revision &&
    snapshot.base === request.base
  );
}

function available(snapshot: Snapshot) {
  return snapshot.runner.used < snapshot.runner.limit && !snapshot.runner.busy;
}

function update(
  store: Store,
  field: "assignment" | "receipt",
  requestId: string,
  value: unknown,
) {
  store.db
    .prepare(
      `UPDATE runner_queue SET ${field}=?,updated=? WHERE project_id=? AND request_id=? AND ${field} IS NULL AND receipt IS NULL`,
    )
    .run(canonical(value), store.now(), store.projectId, requestId);
}

function dispatch(
  store: Store,
  core: Core,
  row: ReturnType<typeof rows>[number],
  snapshots: Map<string, Snapshot>,
  transport?: Transport,
) {
  const queued = projected(row);
  if (queued.receipt) return queued;
  requireState(
    row.controller === store.root,
    "A restored queue is read-only. Resume dispatch from the original Factory state.",
  );
  const { choice, requestId } = queued;
  const request: Request = JSON.parse(String(row.request));
  let assignment = queued.assignment;
  if (!assignment) {
    const eligible = [...snapshots]
      .filter(
        ([name, snap]) =>
          (!choice || name === choice) &&
          compatible(snap, request) &&
          available(snap),
      )
      .sort(([, a], [, b]) => a.runner.used - b.runner.used);
    const selected = eligible[0];
    if (!selected) {
      const matching = [...snapshots].some(
        ([name, snapshot]) =>
          (!choice || name === choice) && compatible(snapshot, request),
      );
      return {
        ...queued,
        state: "queued",
        issue: matching
          ? "Waiting for runner capacity."
          : "Waiting for an available runner with the pinned commit, factory and worker profile.",
      };
    }
    const [name, { projectId, identity }] = selected;
    const pinned = transaction(store.db, () => {
      requireLink(store, { name, projectId, identity });
      update(store, "assignment", requestId, { name, projectId, identity });
      const stored = store.db
        .prepare(
          "SELECT * FROM runner_queue WHERE project_id=? AND request_id=?",
        )
        .get(store.projectId, requestId);
      return projected(stored!);
    });
    if (pinned.receipt) return pinned;
    requireState(pinned.assignment, "Runner assignment was not recorded.");
    assignment = pinned.assignment;
  }
  const linked = requireLink(store, assignment);
  try {
    const result = remote(
      store,
      core,
      ["start", assignment.name],
      transport,
      () => ({ ...request, projectId: assignment.projectId }),
      { ...assignment, checkout: linked.checkout },
    );
    update(store, "receipt", requestId, result.receipt);
    snapshots.set(assignment.name, result);
    return { ...queued, assignment, receipt: result.receipt };
  } catch (error) {
    const code = error instanceof CommandError ? error.code : "unavailable";
    return {
      ...queued,
      assignment,
      state: code === "busy" ? "queued" : "needs_inspection",
      issue:
        error instanceof CommandError
          ? error.message
          : "Runner response unavailable.",
    };
  }
}

function fresh(store: Store, core: Core, transport?: Transport) {
  const linked = linkedRunners(store);
  const machines = linked.some((entry) => entry.herdrId) ? herdrMachines() : [];
  return new Map(
    linked
      .filter(
        (entry) =>
          enabled(entry, machines) &&
          entry.snapshot.capabilities.includes("start"),
      )
      .flatMap((entry) => {
        try {
          const status = remote(
            store,
            core,
            ["status", entry.name],
            transport,
            undefined,
            {
              projectId: entry.projectId,
              identity: entry.snapshot.identity,
            },
          );
          return !entry.checkout || entry.checkout === status.runner?.path
            ? [[entry.name, status] as [string, Snapshot]]
            : [];
        } catch {
          return [];
        }
      }),
  );
}

export function refreshRunners(
  store: Store,
  core: Core,
  transport?: Transport,
) {
  const snapshots = fresh(store, core, transport);
  const queue = rows(store)
    .reverse()
    .map((row) => {
      try {
        return dispatch(store, core, row, snapshots, transport);
      } catch (error) {
        return {
          ...projected(row),
          state: "needs_inspection",
          issue:
            error instanceof CommandError
              ? error.message
              : "Runner unavailable.",
        };
      }
    });
  return {
    queue,
    offline: linkedRunners(store)
      .filter(
        ({ name, snapshot }) =>
          snapshot.capabilities.includes("start") &&
          (!snapshots.has(name) || snapshots.get(name)?.stale),
      )
      .map(({ name }) => name),
  };
}

export function queueRunner(
  store: Store,
  core: Core,
  data: Request,
  transport?: Transport,
) {
  const requestId = validateRequest(store, data);
  const { choice, command, ...rest } = data;
  const runId = id(data.runId);
  const chosen = choice === null ? null : id(choice);
  const request = { ...rest, command: "start" };
  const fields = [
    "version",
    "requestId",
    "projectId",
    "command",
    "runId",
    "expectedVersion",
    "taskType",
    "adapter",
    "base",
    "revision",
    "task",
  ];
  requireState(
    Object.keys(request).length === fields.length &&
      fields.every((field) => Object.hasOwn(request, field)) &&
      command === "remoteStart" &&
      data.expectedVersion === 0 &&
      typeof data.taskType === "string" &&
      data.taskType.trim() &&
      data.taskType.length <= 64 &&
      ["codex", "demo"].includes(String(data.adapter)),
    "Invalid remote start request.",
  );
  const encoded = canonical(request);
  const row = transaction(store.db, () => {
    const prior = store.db
      .prepare("SELECT * FROM runner_queue WHERE project_id=? AND request_id=?")
      .get(store.projectId, requestId);
    if (prior) {
      requireState(
        prior.request === encoded && prior.choice === chosen,
        "Request ID reused with changed payload.",
      );
      return prior;
    }
    requireState(
      !store.db
        .prepare("SELECT 1 FROM runner_queue WHERE project_id=? AND run_id=?")
        .get(store.projectId, runId),
      "This remote run is already in Work.",
    );
    requireState(
      active(store).activeRevision === data.revision &&
        git(store.projectRoot, "rev-parse", "HEAD") === data.base,
      "Project commit or factory changed. Review the run settings.",
    );
    checkDescription(store, data.task as Task);
    requireState(
      linkedRunners(store).some(
        ({ name, snapshot }) =>
          (!chosen || chosen === name) &&
          snapshot.capabilities.includes("start"),
      ),
      "Link a runner with start access first.",
    );
    return store.db
      .prepare(
        `INSERT INTO runner_queue(project_id,request_id,run_id,controller,choice,request,updated)
         VALUES(?,?,?,?,?,?,?) RETURNING *`,
      )
      .get(
        store.projectId,
        requestId,
        runId,
        store.root,
        chosen,
        encoded,
        store.now(),
      )!;
  });
  return dispatch(
    store,
    core,
    row,
    projected(row).assignment ? new Map() : fresh(store, core, transport),
    transport,
  );
}

export function runnerAction(
  store: Store,
  core: Core,
  input: Request,
  transport?: Transport,
) {
  validateRequest(store, input);
  const { name, destinationProject, identity, action, data } = input;
  const assignment = {
    name: id(name),
    projectId: id(destinationProject),
    identity: id(identity),
  };
  const linked = requireLink(store, assignment);
  requireState(
    typeof action === "string" &&
      ["detail", "decide", "cancel", "resume"].includes(action),
    "Unknown runner action.",
  );
  const request = data as Request;
  const runId = id(request?.runId);
  return remote(
    store,
    core,
    action === "detail"
      ? [action, assignment.name, runId]
      : [action, assignment.name],
    transport,
    () => ({
      ...request,
      command: action,
      requestId: input.requestId,
      version: 1,
      projectId: assignment.projectId,
    }),
    { ...assignment, checkout: linked.checkout },
  );
}
