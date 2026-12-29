import { workflowWorkers } from "../delivery/policy.ts";
import { machineName } from "../projects/machine.ts";
import { randomUUID } from "node:crypto";
import { isAbsolute } from "node:path";
import { CommandError, id } from "../contract.ts";
import { git, requireState } from "../delivery/git.ts";
import { checkDescription } from "../delivery/intake.ts";
import type { Task } from "../delivery/protocol.ts";
import { active, showFactory } from "../factory/revisions.ts";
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
  sshTimeout,
  type Transport,
} from "./remote.ts";
import { herdrMachines } from "./herdr-machines.ts";

type Snapshot = ReturnType<typeof destinations>[number]["snapshot"];
type Assignment = {
  name: string;
  projectId: string;
  identity: string;
  attemptId?: string;
};
type Request = Record<string, unknown>;
const refreshBudget = 105000;
const statusBudget = 50000;
const statusTimeout = 30000;

function rows(store: Store) {
  return store.db
    .prepare(
      "SELECT * FROM runner_queue WHERE project_id=? ORDER BY updated DESC,request_id",
    )
    .all(store.projectId);
}

function projected(row: ReturnType<typeof rows>[number]) {
  const abandoned = row.abandoned === 1;
  return {
    requestId: String(row.request_id),
    runId: String(row.run_id),
    choice: row.choice as string | null,
    abandoned,
    canCancel:
      !abandoned &&
      !row.receipt &&
      (!row.assignment || row.transmission === "pending"),
    canAbandon:
      !abandoned &&
      !row.receipt &&
      !!row.assignment &&
      row.transmission !== "pending",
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
    const row = queueRow(store, requestId);
    requireState(
      row && row.controller === store.root,
      "Cancel from the original Factory state.",
    );
    const queued = projected(row);
    if (queued.receipt?.state === "canceled")
      return { runId: queued.runId, ...queued.receipt };
    requireState(
      queued.canCancel,
      "The runner may have started this delivery. Reconcile it before canceling.",
    );
    const result = { runId: String(row.run_id), state: "canceled", version: 0 };
    store.db
      .prepare(
        "UPDATE runner_queue SET assignment=NULL,transmission=NULL,receipt=?,updated=? WHERE project_id=? AND request_id=?",
      )
      .run(canonical(result), store.now(), store.projectId, requestId);
    return result;
  });
}

export function abandonQueuedRunner(store: Store, input: Request) {
  validateRequest(store, input);
  const requestId = id(input.queuedRequestId);
  return transaction(store.db, () => {
    const row = queueRow(store, requestId);
    requireState(
      row && row.controller === store.root,
      "Stop retries from the original Factory state.",
    );
    const queued = projected(row);
    if (queued.abandoned) return queued;
    requireState(
      queued.canAbandon,
      "Only an unresolved runner start can stop being retried.",
    );
    return projected(
      store.db
        .prepare(
          "UPDATE runner_queue SET abandoned=1,updated=? WHERE project_id=? AND request_id=? RETURNING *",
        )
        .get(store.now(), store.projectId, requestId)!,
    );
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
      .get(store.projectId, machineName(store.db), name, projectId, identity);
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
        machineName(store.db),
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

function requireLink(
  store: Store,
  assignment: Assignment,
  machines?: ReturnType<typeof herdrMachines>,
) {
  requireState(
    store.db
      .prepare(
        `SELECT 1 FROM destinations d JOIN project_destinations l USING(machine,name)
       WHERE l.project_id=? AND d.machine=? AND d.name=? AND d.project=? AND d.identity=?`,
      )
      .get(
        store.projectId,
        machineName(store.db),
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
    entry && enabled(entry, machines ?? (entry.herdrId ? herdrMachines() : [])),
    "Herdr runner is disabled, missing or changed.",
  );
  return entry;
}

function policyWorkers(store: Store, revision: string) {
  const { manifest } = showFactory(store, revision);
  if (!manifest.execution) return 0;
  return workflowWorkers(manifest).length;
}

function compatible(snapshot: Snapshot, request: Request, count: number) {
  return (
    !snapshot.stale &&
    (!count ||
      (snapshot.runner?.policy?.length === count &&
        snapshot.runner.policy.every((issue: unknown) => issue === null))) &&
    snapshot.capabilities.includes("start") &&
    snapshot.runner?.adapters?.includes(request.adapter) &&
    (request.adapter === "demo" ||
      (snapshot.runner.mcp ?? []).every(
        (s: { state: string }) =>
          s.state === "ready" || s.state === "unchecked",
      )) &&
    snapshot.revision === request.revision &&
    snapshot.base === request.base
  );
}

function available(snapshot: Snapshot) {
  return (
    (snapshot.runner.unlimited ||
      snapshot.runner.used < snapshot.runner.limit) &&
    !snapshot.runner.busy
  );
}

function queueRow(store: Store, requestId: string) {
  return store.db
    .prepare("SELECT * FROM runner_queue WHERE project_id=? AND request_id=?")
    .get(store.projectId, requestId);
}

function dispatch(
  store: Store,
  core: Core,
  row: ReturnType<typeof rows>[number],
  snapshots: Map<string, Snapshot>,
  machines: ReturnType<typeof herdrMachines>,
  deadline: number,
  transport?: Transport,
) {
  let queued = projected(row);
  if (queued.receipt || queued.abandoned) return queued;
  requireState(
    row.controller === store.root,
    "A restored queue is read-only. Resume dispatch from the original Factory state.",
  );
  const { choice, requestId } = queued;
  const request: Request = JSON.parse(String(row.request));
  let rejection: string | undefined;
  while (performance.now() + sshTimeout <= deadline) {
    if (!queued.assignment) {
      const count = policyWorkers(store, String(request.revision));
      const matching = [...snapshots].filter(
        ([name, snapshot]) =>
          (!choice || name === choice) && compatible(snapshot, request, count),
      );
      const selected = matching
        .filter(([, snapshot]) => available(snapshot))
        .sort(([, a], [, b]) => a.runner.used - b.runner.used)[0];
      if (!selected)
        return {
          ...queued,
          state: "queued",
          issue:
            rejection ??
            (matching.length
              ? "Waiting for runner capacity."
              : "Waiting for an available runner with the pinned commit, factory and worker profile."),
        };
      const [name, { projectId, identity }] = selected;
      queued = transaction(store.db, () => {
        const assignment = {
          name,
          projectId,
          identity,
          attemptId: randomUUID(),
        };
        store.db
          .prepare(
            "UPDATE runner_queue SET assignment=?,transmission='pending',updated=? WHERE project_id=? AND request_id=? AND assignment IS NULL AND receipt IS NULL AND abandoned=0",
          )
          .run(canonical(assignment), store.now(), store.projectId, requestId);
        return projected(queueRow(store, requestId)!);
      });
      if (queued.receipt || queued.abandoned) return queued;
    }
    const { assignment } = queued;
    requireState(assignment, "Runner assignment was not recorded.");
    const encoded = canonical(assignment);
    let transmission: "first" | "retry" | undefined;
    try {
      const linked = requireLink(store, assignment, machines);
      const result = remote(
        store,
        core,
        ["start", assignment.name],
        (target, message) => {
          const claimed = store.db
            .prepare(
              `UPDATE runner_queue SET
                transmission=CASE WHEN transmission='pending' THEN 'first' ELSE 'retry' END,
                updated=? WHERE project_id=? AND request_id=? AND assignment=? AND receipt IS NULL AND abandoned=0
                RETURNING transmission`,
            )
            .get(store.now(), store.projectId, requestId, encoded);
          requireState(claimed, "Runner assignment changed before sending.");
          transmission = claimed.transmission as "first" | "retry";
          return (transport ?? ssh)(target, message);
        },
        () => ({
          ...request,
          requestId: assignment.attemptId ?? requestId,
          projectId: assignment.projectId,
        }),
        { ...assignment, checkout: linked.checkout, placement: true },
      );
      store.db
        .prepare(
          "UPDATE runner_queue SET receipt=?,updated=? WHERE project_id=? AND request_id=? AND assignment=? AND receipt IS NULL",
        )
        .run(
          canonical(result.receipt),
          store.now(),
          store.projectId,
          requestId,
          encoded,
        );
      snapshots.set(assignment.name, result);
      return projected(queueRow(store, requestId)!);
    } catch (error) {
      const durableRejection =
        error instanceof CommandError && error.code === "no_start";
      const canRelease =
        error instanceof CommandError &&
        (durableRejection ||
          !transmission ||
          (transmission === "first" && error.code === "start_refused"));
      if (canRelease) {
        const released = store.db
          .prepare(
            `UPDATE runner_queue SET assignment=NULL,transmission=NULL,updated=?
             WHERE project_id=? AND request_id=? AND assignment=? AND receipt IS NULL AND abandoned=0
             AND (? OR transmission=?) RETURNING *`,
          )
          .get(
            store.now(),
            store.projectId,
            requestId,
            encoded,
            Number(durableRejection),
            transmission ?? "pending",
          );
        const snapshot = snapshots.get(assignment.name);
        if (snapshot?.runner) snapshot.runner.busy = true;
        if (released) {
          queued = projected(released);
          rejection = error.message;
          continue;
        }
      }
      store.db
        .prepare(
          "UPDATE runner_queue SET updated=? WHERE project_id=? AND request_id=? AND assignment=? AND receipt IS NULL AND abandoned=0",
        )
        .run(store.now(), store.projectId, requestId, encoded);
      queued = projected(queueRow(store, requestId)!);
      if (queued.receipt || queued.abandoned) return queued;
      return {
        ...queued,
        state: "needs_inspection",
        issue:
          error instanceof CommandError
            ? error.message
            : "Runner response unavailable.",
      };
    }
  }
  return {
    ...queued,
    state: queued.assignment ? "needs_inspection" : "queued",
    issue: rejection ?? "Waiting for the next runner refresh.",
  };
}

function runnerInventory(linked: ReturnType<typeof linkedRunners>) {
  return linked.some((entry) => entry.herdrId) ? herdrMachines() : [];
}

function fresh(
  store: Store,
  core: Core,
  linked: ReturnType<typeof linkedRunners>,
  machines: ReturnType<typeof herdrMachines>,
  transport?: Transport,
) {
  const deadline = performance.now() + statusBudget;
  const candidates = linked
    .filter(({ snapshot }) => snapshot.capabilities.includes("start"))
    .sort((a, b) => (a.snapshot.checked ?? 0) - (b.snapshot.checked ?? 0));
  const snapshots = new Map<string, Snapshot>();
  const offline: string[] = [];
  const unchecked: string[] = [];
  for (const entry of candidates) {
    if (!enabled(entry, machines)) {
      offline.push(entry.name);
      continue;
    }
    if (performance.now() + statusTimeout > deadline) {
      unchecked.push(entry.name);
      continue;
    }
    try {
      const status = remote(
        store,
        core,
        ["status", entry.name],
        transport ??
          ((target, message) =>
            ssh(target, message, undefined, undefined, statusTimeout)),
        undefined,
        { projectId: entry.projectId, identity: entry.snapshot.identity },
      );
      if (
        !status.stale &&
        (!entry.checkout || entry.checkout === status.runner?.path)
      ) {
        snapshots.set(entry.name, status);
        continue;
      }
    } catch {}
    store.db
      .prepare(
        "UPDATE destinations SET cached=json_set(cached,'$.checked',?) WHERE machine=? AND name=? AND identity=?",
      )
      .run(
        Date.now(),
        machineName(store.db),
        entry.name,
        entry.snapshot.identity,
      );
    offline.push(entry.name);
  }
  return { snapshots, offline, unchecked };
}

export function refreshRunners(
  store: Store,
  core: Core,
  transport?: Transport,
) {
  const deadline = performance.now() + refreshBudget;
  const linked = linkedRunners(store);
  const machines = runnerInventory(linked);
  const { snapshots, offline, unchecked } = fresh(
    store,
    core,
    linked,
    machines,
    transport,
  );
  const queue = rows(store)
    .reverse()
    .map((row) => {
      try {
        return dispatch(
          store,
          core,
          row,
          snapshots,
          machines,
          deadline,
          transport,
        );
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
    offline: offline.filter((name) => !snapshots.has(name)),
    unchecked: unchecked.filter((name) => !snapshots.has(name)),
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
  const request: Request = { ...rest, command: "start" };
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
    const prior = queueRow(store, requestId);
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
    const count = policyWorkers(store, String(request.revision));
    if (count)
      requireState(
        linkedRunners(store).some(
          ({ name, snapshot }) =>
            (!chosen || chosen === name) &&
            compatible(snapshot, request, count),
        ),
        "No compatible machine for every worker. Refresh Machines and check compatibility.",
      );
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
  if (row.receipt || row.abandoned === 1) return projected(row);
  const deadline = performance.now() + refreshBudget;
  const linked = linkedRunners(store);
  const machines = runnerInventory(linked);
  const snapshots = row.assignment
    ? new Map<string, Snapshot>()
    : fresh(
        store,
        core,
        linked.filter(({ name }) => !chosen || name === chosen),
        machines,
        transport,
      ).snapshots;
  return dispatch(store, core, row, snapshots, machines, deadline, transport);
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
