import { machineName } from "../projects/machine.ts";
import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { readSync } from "node:fs";
import type { Core } from "../runtime/core.ts";
import { CommandError, id } from "../contract.ts";
import { Store } from "../storage/store.ts";
import { requireState, git } from "../delivery/git.ts";
import { localAddress } from "../runtime/core.ts";
import { assess, hostArch, issues, type Issue } from "../delivery/policy.ts";
import { active, showFactory, ready } from "../factory/revisions.ts";
import { submit, submitRemote } from "../delivery/submit.ts";
import { register, wake } from "../delivery/coordinator.ts";
import { openDatabase, transaction } from "../storage/database.ts";
import { capacity } from "../projects/registry.ts";
import { control } from "../delivery/engine.ts";
import { load, verifyEvidence } from "../delivery/records.ts";
import { envelope } from "../commands.ts";
import { withReceipt } from "../storage/receipts.ts";
import { finishAcceptance, passesReview } from "../delivery/decision.ts";
import { assertCheckout } from "../projects/identity.ts";
import { probe, sessionSupport } from "../delivery/isolation.ts";
import { requireCodex } from "../delivery/codex.ts";
import { checkLinuxRunnerDirectories } from "../delivery/intake.ts";
import {
  machineReadiness,
  mcpOperation,
  remoteReadiness,
} from "../mcp/service.ts";

type Message = {
  version: 1;
  projectId: string;
  identity: string;
  action:
    | "status"
    | "start"
    | "detail"
    | "decide"
    | "cancel"
    | "resume"
    | "mcp";
  runId?: string;
  checkout?: string;
  placement?: true;
  request?: Record<string, unknown>;
};
const sshTarget =
  /^(?:ssh:\/\/)?(?:[a-zA-Z0-9_][a-zA-Z0-9_.-]{0,63}@)?(?:[a-zA-Z0-9][a-zA-Z0-9_.-]{0,127}|\[[a-fA-F0-9:]+\])(?::[0-9]{1,5})?$/;

function validTarget(target: string) {
  return (
    sshTarget.test(target) &&
    (target.startsWith("ssh://") || !/:\d+$/.test(target))
  );
}
export type Transport = (target: string, message: Message) => any;
const manageActions = ["detail", "decide", "cancel", "resume"];
const maxRequest = 96 * 1024;
export const sshTimeout = 45000;

export function bridgeFailure(stdout: string) {
  if (Buffer.byteLength(stdout) <= 4096) {
    try {
      const reply = JSON.parse(stdout);
      if (
        reply?.ok === false &&
        [
          "busy",
          "conflict",
          "forbidden",
          "invalid",
          "stale",
          "unavailable",
          "unsupported",
        ].includes(reply.error?.code) &&
        typeof reply.error.message === "string" &&
        reply.error.message.trim()
      )
        return new CommandError(reply.error.code, reply.error.message);
    } catch {}
  }
  return new CommandError(
    "forbidden",
    "Destination refused the request. Check access and the project binding.",
  );
}

function input() {
  const buffer = Buffer.alloc(maxRequest + 1);
  let size = 0;
  while (size < buffer.length) {
    const count = readSync(0, buffer, size, buffer.length - size, null);
    if (!count) break;
    size += count;
  }
  requireState(size <= maxRequest, "Remote request exceeds 96 KiB.");
  return JSON.parse(buffer.subarray(0, size).toString("utf8"));
}
export function ssh(
  target: string,
  message: Message,
  bridge = "sheep-factory-bridge",
  config?: string,
  timeout = sshTimeout,
) {
  requireState(validTarget(target), "Invalid SSH target.");
  requireState(
    bridge === "sheep-factory-bridge" ||
      /^\/(?:[a-zA-Z0-9_-][a-zA-Z0-9_.-]*\/)*sheep-factory-bridge$/.test(
        bridge,
      ),
    "Invalid bridge path.",
  );
  const result = spawnSync(
    "/usr/bin/ssh",
    [
      "-T",
      ...(config ? ["-F", config] : []),
      "-oBatchMode=yes",
      "-oStrictHostKeyChecking=yes",
      "-oForwardAgent=no",
      "-oClearAllForwardings=yes",
      "-oControlPath=none",
      "-oConnectTimeout=8",
      "--",
      target,
      bridge,
    ],
    {
      input: JSON.stringify(message),
      encoding: "utf8",
      timeout,
      killSignal: "SIGKILL",
      maxBuffer: 1536 * 1024,
    },
  );
  if (result.error || result.status === 255 || result.signal) return null;
  if (result.status !== 0) throw bridgeFailure(result.stdout);
  try {
    return JSON.parse(result.stdout);
  } catch {
    throw new CommandError("invalid", "Invalid bridge reply.");
  }
}
export function grant(store: Store, access: string) {
  requireState(
    ["read", "start", "manage", "off"].includes(access),
    "Choose read, start, manage or off.",
  );
  const projectId = store.projectId;
  if (access === "off") {
    store.db
      .prepare("DELETE FROM remote_permissions WHERE project_id=?")
      .run(projectId);
    return { projectId, access };
  }
  requireState(
    active(store).activeRevision,
    "Bind a factory on the destination first.",
  );
  const identity = randomUUID();
  store.db
    .prepare(
      "INSERT OR REPLACE INTO remote_permissions(project_id,identity,access,manage) VALUES(?,?,?,?)",
    )
    .run(
      projectId,
      identity,
      access === "manage" ? "start" : access,
      Number(access === "manage"),
    );
  return { machine: machineName(store.db), projectId, identity, access };
}

function summary(run: ReturnType<typeof load>) {
  return { runId: run.runId, version: run.version, state: run.state };
}

function reviewDetail(store: Store, runId: string) {
  const run = load(store, runId);
  const { candidate, gate, review, check, regression } = run;
  let canAccept = run.state === "await_owner" && passesReview(run);
  if (canAccept) {
    try {
      verifyEvidence(store, run);
    } catch {
      canAccept = false;
    }
  }
  const detail = {
    ...summary(run),
    policyEvents: run.policyEvents,
    task: run.task.task,
    acceptance: run.task.acceptance,
    attempt: run.attempt,
    stage: run.stage,
    base: run.base,
    revision: run.revision,
    branch: run.branch,
    diff: candidate?.diff,
    gate: gate && {
      gateId: gate.gateId,
      candidateDigest: gate.candidateDigest,
      evidenceDigest: gate.evidenceDigest,
    },
    canAccept,
    review,
    check,
    regression,
  };
  requireState(
    Buffer.byteLength(JSON.stringify(detail)) <= 1024 * 1024,
    "Review exceeds the remote view limit. Inspect it on the runner.",
  );
  return detail;
}

function placementRefusal(
  message: Message,
  error: CommandError,
  machine: string,
) {
  if (
    message?.placement !== true ||
    message.version !== 1 ||
    message.action !== "start" ||
    message.request?.command !== "start" ||
    message.request.version !== 1 ||
    message.request.projectId !== message.projectId
  )
    throw error;
  return {
    version: 1,
    projectId: id(message.projectId),
    identity: id(message.identity),
    machine,
    requestId: id(message.request.requestId),
    refused: error.message,
  };
}

export function serve(
  store: Store,
  core: Core,
  message: Message,
  dispatch = wake,
) {
  const result = transaction(store.db, () => {
    const p = store.projectId;
    const permission = store.db
      .prepare(
        "SELECT identity,access,manage FROM remote_permissions WHERE project_id=?",
      )
      .get(p);
    try {
      requireState(
        permission &&
          message?.version === 1 &&
          message.projectId === p &&
          message.identity === permission.identity &&
          (message.checkout === undefined ||
            message.checkout === store.projectRoot) &&
          active(store).activeRevision,
        "Invalid bridge identity, protocol or project.",
      );
      assertCheckout(store);
      if (process.platform === "linux") checkLinuxRunnerDirectories(store);
    } catch (error) {
      if (error instanceof CommandError)
        return placementRefusal(message, error, machineName(store.db));
      throw error;
    }
    const start = permission?.access === "start";
    const manage = permission?.manage === 1;
    if (manageActions.includes(message.action)) {
      requireState(manage, "Remote management permission required.");
      const action = message.action;
      const binding = {
        version: 1,
        projectId: p,
        identity: message.identity,
        machine: machineName(store.db),
      };
      if (action === "detail") {
        requireState(!message.request, "Unexpected detail request data.");
        return { ...binding, detail: reviewDetail(store, id(message.runId)) };
      }
      const data = message.request;
      requireState(
        data &&
          data.command === action &&
          data.projectId === p &&
          data.version === 1,
        "Invalid remote management request.",
      );
      const runId = id(data.runId);
      let receipt;
      if (action === "decide") {
        const result = envelope(store, core, data);
        if (!result.ok)
          throw new CommandError(result.error.code, result.error.message);
        receipt = summary(result.result as ReturnType<typeof load>);
        register(store, runId);
      } else {
        receipt = withReceipt(store, data, ["runId", "expectedVersion"], () => {
          const run = control(
            store,
            runId,
            action as "cancel" | "resume",
            data.expectedVersion,
          );
          register(store, runId);
          return summary(run);
        });
      }
      return { ...binding, receipt };
    }
    let receipt;
    if (message.action === "start") {
      const data = message.request;
      if (!start)
        return placementRefusal(
          message,
          new CommandError("forbidden", "Start permission required."),
          machineName(store.db),
        );
      requireState(
        data?.command === "start" &&
          !("target" in data) &&
          data.projectId === p &&
          data.version === 1,
        "Start permission required.",
      );
      const result = message.placement
        ? submitRemote(store, core, data)
        : submit(store, core, data);
      if ("noStart" in result)
        return {
          version: 1,
          projectId: p,
          identity: message.identity,
          machine: machineName(store.db),
          busy: true,
          noStart: result.noStart,
          requestId: data.requestId,
        };
      receipt = result;
    } else
      requireState(
        message.action === "status" && !message.request,
        "Unknown bridge operation.",
      );
    const runs = store.db
      .prepare(
        `SELECT d.run_id AS runId,d.version,d.state,d.updated,json_extract(e.snapshot,'$.job.address') AS terminal
 FROM deliveries d JOIN delivery_events e USING(project_id,run_id,version) WHERE d.project_id=? ORDER BY d.updated DESC LIMIT 100`,
      )
      .all(p);
    const revision = active(store).activeRevision;
    const base = git(store.projectRoot, "rev-parse", "HEAD");
    const manifest =
      start && revision && ready(store, revision)
        ? showFactory(store, revision).manifest
        : undefined;
    const checks = manifest?.execution
      ? assess(manifest, store.projectRoot, base)
      : undefined;
    return {
      version: 1,
      projectId: p,
      identity: message.identity,
      machine: machineName(store.db),
      capabilities: manage
        ? ["status", "start", ...manageActions]
        : start
          ? ["status", "start"]
          : ["status"],
      ...(start && {
        runner: {
          path: store.projectRoot,
          platform: process.platform,
          arch: hostArch,
          policy: checks?.map((c) => c.issue ?? "ready"),
          mcp: machineReadiness(store),
          needsSessions: !!manifest?.blueprint.plan,
          adapters: [] as string[],
          ...capacity(store),
          busy: runs.some(
            (run) =>
              ![
                "reported",
                "accepted",
                "discarded",
                "failed",
                "canceled",
              ].includes(String(run.state)),
          ),
        },
      }),
      revision,
      base,
      runs,
      receipt,
      at: new Date(store.now()).toISOString(),
    };
  });
  if ("receipt" in result && result.receipt) {
    if (message.action === "decide" && result.receipt.state === "accepting")
      result.receipt = summary(
        finishAcceptance(store, load(store, result.receipt.runId)),
      );
    dispatch(store, result.receipt.runId);
  }
  if ("runner" in result && result.runner && probe()) {
    result.runner.adapters.push("demo");
    if (process.platform === "darwin") {
      try {
        const { binary } = requireCodex(store, core);
        if (
          probe(binary) &&
          (!result.runner.needsSessions || sessionSupport(binary))
        )
          result.runner.adapters.push("codex");
      } catch {}
    }
  }
  return result;
}

function serveRequest(store: Store, core: Core, message: Message) {
  try {
    return serve(store, core, message);
  } catch (error) {
    if (
      error instanceof CommandError &&
      error.code === "busy" &&
      message.action === "start"
    )
      return {
        version: 1,
        projectId: store.projectId,
        identity: message.identity,
        machine: machineName(store.db),
        busy: true,
      };
    throw error;
  }
}

export async function serveMachine(home: string, core: Core) {
  const message = input() as Message;
  const projectId = id(message?.projectId);
  const identity = id(message?.identity);
  requireState(message.version === 1, "Unsupported remote protocol.");
  const db = openDatabase(home);
  let root, machine;
  try {
    machine = machineName(db);
    root = db
      .prepare(
        `SELECT p.root FROM projects p JOIN remote_permissions r USING(project_id)
       WHERE p.project_id=? AND p.machine=? AND r.identity=?`,
      )
      .get(projectId, machine, identity)?.root;
  } finally {
    db.close();
  }
  if (typeof root !== "string")
    return placementRefusal(
      message,
      new CommandError(
        "forbidden",
        "Invalid bridge identity, protocol or project.",
      ),
      machine,
    );
  let store: Store;
  try {
    store = new Store(home, Date.now, root);
  } catch (error) {
    if (error instanceof CommandError && error.code === "stale")
      return placementRefusal(message, error, machine);
    throw error;
  }
  try {
    if (store.projectId !== projectId)
      return placementRefusal(
        message,
        new CommandError("stale", "Enrolled checkout changed."),
        machine,
      );
    if (message.action === "mcp") return await serveMcp(store, message);
    return serveRequest(store, core, message);
  } finally {
    store.close();
  }
}

async function serveMcp(store: Store, message: Message) {
  const binding = {
    version: 1,
    projectId: store.projectId,
    identity: message.identity,
    machine: machineName(store.db),
  };
  try {
    const permission = store.db
      .prepare(
        "SELECT identity,manage FROM remote_permissions WHERE project_id=?",
      )
      .get(store.projectId);
    requireState(
      permission?.identity === message.identity && permission.manage === 1,
      "Remote management permission required.",
    );
    return { ...binding, server: await mcpOperation(store, message.request) };
  } catch (error) {
    if (error instanceof CommandError)
      return {
        ...binding,
        error: { code: error.code, message: error.message },
      };
    throw error;
  }
}

export function remoteMcp(
  store: Store,
  name: string,
  request: Record<string, unknown>,
  transport: Transport = ssh,
) {
  const row = store.db
    .prepare("SELECT * FROM destinations WHERE machine=? AND name=?")
    .get(machineName(store.db), id(name));
  requireState(row, "Choose a connected machine.");
  const previous = JSON.parse(String(row.cached));
  requireState(
    previous?.capabilities?.includes("detail"),
    "Remote management permission required.",
  );
  const message: Message = {
    version: 1,
    projectId: String(row.project),
    identity: String(row.identity),
    action: "mcp",
    request,
  };
  const reply = transport(String(row.target), message);
  if (!reply) throw new CommandError("unavailable", "Destination unavailable.");
  requireState(
    reply.version === 1 &&
      reply.identity === message.identity &&
      reply.projectId === message.projectId &&
      reply.machine === previous.machine,
    "Bridge identity, capability or protocol changed.",
  );
  if (reply.error)
    throw new CommandError(
      typeof reply.error.code === "string" ? reply.error.code : "unavailable",
      typeof reply.error.message === "string"
        ? reply.error.message.slice(0, 300)
        : "The machine refused the request.",
    );
  return remoteReadiness([reply.server])[0] ?? null;
}
export function linkDestination(
  store: Store,
  name: string,
  project: string,
  identity: string,
) {
  const result = store.db
    .prepare(
      `INSERT INTO project_destinations(project_id,machine,name)
     SELECT ?,machine,name FROM destinations
     WHERE machine=? AND name=? AND project=? AND identity=?
     ON CONFLICT DO NOTHING`,
    )
    .run(store.projectId, machineName(store.db), name, project, identity);
  requireState(
    result.changes === 1,
    "Enrollment changed or already linked. Refresh Machines.",
  );
  return { linked: name };
}

export function destinations(store: Store) {
  return store.db
    .prepare(
      `SELECT d.name,d.target,d.project,d.cached,l.name AS linked,l.herdr_id,l.herdr_target,l.checkout
       FROM destinations d LEFT JOIN project_destinations l
       ON l.machine=d.machine AND l.name=d.name AND l.project_id=?
       WHERE d.machine=? ORDER BY d.name`,
    )
    .all(store.projectId, machineName(store.db))
    .map((r) => ({
      name: String(r.name),
      target: String(r.target),
      projectId: String(r.project),
      linked: !!r.linked,
      herdrId: typeof r.herdr_id === "string" ? r.herdr_id : null,
      herdrTarget: typeof r.herdr_target === "string" ? r.herdr_target : null,
      checkout: typeof r.checkout === "string" ? r.checkout : null,
      snapshot: JSON.parse(String(r.cached)),
    }));
}

export function remote(
  store: Store,
  core: Core,
  args: string[],
  transport: Transport = ssh,
  read = input,
  pinned?: {
    projectId: string;
    identity: string;
    checkout?: string | null;
    placement?: true;
  },
) {
  const [action, key, host, project, token] = args;
  if (action === "serve" && args.length === 1)
    return serveRequest(store, core, read());
  if (!action || action === "list") return destinations(store);
  const name = id(key),
    machine = machineName(store.db);
  if (action === "grant" && args.length === 2) return grant(store, name);
  if (action === "remove" && args.length === 2)
    return {
      removed: !!store.db
        .prepare("DELETE FROM destinations WHERE machine=? AND name=?")
        .run(machine, name).changes,
    };
  const enroll = action === "enroll";
  requireState(
    enroll
      ? args.length === 5 && typeof host === "string" && validTarget(host)
      : action === "detail"
        ? args.length === 3
        : args.length === 2 &&
          (action === "status" ||
            action === "start" ||
            manageActions.includes(action ?? "")),
    "Use remote enroll NAME SSH_ALIAS PROJECT_ID IDENTITY, status NAME, start NAME, detail NAME RUN, decide NAME, cancel NAME, resume NAME or remove NAME.",
  );
  const row = store.db
    .prepare("SELECT * FROM destinations WHERE machine=? AND name=?")
    .get(machine, name);
  requireState(
    enroll ? !row : row,
    "Choose a new name to enroll or an existing name to reconnect.",
  );
  const target = enroll ? host! : String(row!.target),
    projectId = enroll ? id(project) : String(row!.project),
    identity = enroll ? id(token) : String(row!.identity);
  requireState(
    !pinned || (pinned.projectId === projectId && pinned.identity === identity),
    "Runner enrollment changed.",
  );
  const previous = row ? JSON.parse(String(row.cached)) : null;
  const starting = action === "start";
  const managing = manageActions.includes(action ?? "");
  const message: Message = {
    version: 1,
    projectId,
    identity,
    ...(pinned?.checkout ? { checkout: pinned.checkout } : {}),
    ...(starting && pinned?.placement ? { placement: true as const } : {}),
    action: starting || managing ? (action as Message["action"]) : "status",
  };
  if (managing) {
    requireState(
      previous.capabilities.includes(action),
      "Remote management permission required.",
    );
    if (action === "detail") message.runId = id(host);
    else {
      const request = read();
      requireState(
        request?.command === action &&
          request.projectId === projectId &&
          request.version === 1,
        "Send a request for the enrolled project.",
      );
      id(request.requestId);
      id(request.runId);
      message.request = request;
    }
  }
  if (starting) {
    requireState(
      previous.capabilities.includes("start"),
      "Destination is read-only.",
    );
    const request = read();
    requireState(
      request?.command === "start" &&
        request.projectId === projectId &&
        request.version === 1,
      "Send a start request for the enrolled project.",
    );
    id(request.requestId);
    id(request.runId);
    message.request = request;
  }
  const reply = transport(target, message);
  if (!reply) {
    if (enroll || starting || managing)
      throw new CommandError(
        "unavailable",
        starting || (managing && action !== "detail")
          ? "Unknown delivery or decision. Reconnect using the identical request and ID."
          : "Destination unavailable.",
      );
    return { ...previous, stale: true, capabilities: [] };
  }
  requireState(
    reply.version === 1 &&
      reply.identity === identity &&
      reply.projectId === projectId &&
      typeof reply.machine === "string" &&
      (!previous || previous.machine === reply.machine),
    "Bridge identity, capability or protocol changed.",
  );
  if (managing) {
    const payload = action === "detail" ? reply.detail : reply.receipt;
    requireState(
      payload?.runId === (message.runId ?? message.request?.runId) &&
        Number.isSafeInteger(payload?.version),
      "Invalid remote run response.",
    );
    return payload;
  }
  if (
    message.placement &&
    reply.requestId === message.request?.requestId &&
    typeof reply.refused === "string" &&
    reply.refused.length <= 256
  )
    throw new CommandError("start_refused", reply.refused);
  if (starting && reply.busy === true) {
    if (
      message.placement &&
      reply.requestId === message.request?.requestId &&
      typeof reply.noStart === "string" &&
      reply.noStart.length <= 256
    )
      throw new CommandError("no_start", reply.noStart);
    throw new CommandError(
      "busy",
      "This machine has reached its delivery limit.",
    );
  }
  requireState(
    Array.isArray(reply.capabilities) &&
      reply.capabilities.includes("status") &&
      Array.isArray(reply.runs) &&
      (!starting || reply.receipt?.runId === message.request!.runId),
    "Bridge identity, capability or protocol changed.",
  );
  const snapshot = {
    version: 1,
    identity,
    projectId,
    machine: reply.machine,
    capabilities: reply.capabilities.filter(
      (s: unknown) =>
        s === "start" ||
        s === "status" ||
        (typeof s === "string" && manageActions.includes(s)),
    ),
    revision: id(reply.revision),
    base: id(reply.base),
    at: new Date(reply.at).toISOString(),
    checked: Date.now(),
    runner: reply.runner && {
      path:
        typeof reply.runner.path === "string" &&
        reply.runner.path.startsWith("/")
          ? reply.runner.path
          : null,
      platform: String(reply.runner.platform),
      arch: ["aarch64", "x86_64"].includes(reply.runner.arch)
        ? String(reply.runner.arch)
        : "unknown",
      policy:
        Array.isArray(reply.runner.policy) && reply.runner.policy.length <= 1024
          ? reply.runner.policy.map((code: unknown) =>
              code === "ready"
                ? null
                : typeof code === "string" && Object.hasOwn(issues, code)
                  ? issues[code as Issue]
                  : "Unsupported policy check.",
            )
          : undefined,
      adapters: Array.isArray(reply.runner.adapters)
        ? reply.runner.adapters.filter(
            (item: unknown) => item === "demo" || item === "codex",
          )
        : [],
      mcp: remoteReadiness(reply.runner.mcp),
      limit: Number(reply.runner.limit),
      used: Number(reply.runner.used),
      busy: reply.runner.busy === true,
    },
    runs: reply.runs.slice(0, 100).map((entry: Record<string, unknown>) => ({
      runId: id(entry.runId),
      version: Number(entry.version),
      state: id(entry.state),
      updated: new Date(String(entry.updated)).toISOString(),
      terminal:
        typeof entry.terminal === "string" && localAddress(entry.terminal)
          ? entry.terminal
          : null,
    })),
  };
  const receipt = starting
    ? {
        runId: id(reply.receipt.runId),
        state: id(reply.receipt.state),
        version: Number(reply.receipt.version),
      }
    : undefined;
  if (enroll)
    store.db
      .prepare("INSERT INTO destinations VALUES(?,?,?,?,?,?)")
      .run(
        machine,
        name,
        target,
        identity,
        projectId,
        JSON.stringify(snapshot),
      );
  else
    store.db
      .prepare(
        "UPDATE destinations SET cached=? WHERE machine=? AND name=? AND identity=?",
      )
      .run(JSON.stringify(snapshot), machine, name, identity);
  return { ...snapshot, receipt, stale: false };
}
