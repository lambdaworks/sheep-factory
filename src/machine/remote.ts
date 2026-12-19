import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { hostname } from "node:os";
import type { Core } from "../runtime/core.ts";
import { CommandError, id } from "../contract.ts";
import { type Store } from "../storage/store.ts";
import { requireState, git } from "../delivery/git.ts";
import { localAddress } from "../runtime/core.ts";
import { active } from "../factory/revisions.ts";
import { submit } from "../delivery/submit.ts";
import { wake } from "../delivery/coordinator.ts";
import { transaction } from "../storage/database.ts";

type Message = {
  version: 1;
  projectId: string;
  identity: string;
  action: "status" | "start";
  request?: Record<string, unknown>;
};
const hostAlias = /^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,127}$/;
type Transport = (target: string, message: Message) => any;
export function ssh(
  target: string,
  message: Message,
  bridge = "herdr-factory-bridge",
) {
  requireState(hostAlias.test(target), "Invalid SSH alias.");
  // A temporary installation may live outside the destination's login PATH.
  // The only remote command is the bridge executable. Requests use stdin.
  requireState(
    bridge === "herdr-factory-bridge" ||
      /^\/(?:[a-zA-Z0-9_-][a-zA-Z0-9_.-]*\/)*herdr-factory-bridge$/.test(
        bridge,
      ),
    "Invalid bridge path.",
  );
  const result = spawnSync(
    "/usr/bin/ssh",
    [
      "-T",
      "-oBatchMode=yes",
      "-oStrictHostKeyChecking=yes",
      "-oForwardAgent=no",
      "-oClearAllForwardings=yes",
      "-oConnectTimeout=8",
      "--",
      target,
      bridge,
    ],
    {
      input: JSON.stringify(message),
      encoding: "utf8",
      timeout: 45000,
      maxBuffer: 512 * 1024,
    },
  );
  if (result.error || result.status === 255 || result.signal) return null;
  if (result.status !== 0)
    throw new CommandError(
      "forbidden",
      "Destination refused the request. Check access and the project binding.",
    );
  try {
    return JSON.parse(result.stdout);
  } catch {
    throw new CommandError("invalid", "Invalid bridge reply.");
  }
}
export function grant(store: Store, access: string) {
  requireState(
    ["read", "start", "off"].includes(access),
    "Choose read, start or off.",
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
    .prepare("INSERT OR REPLACE INTO remote_permissions VALUES(?,?,?)")
    .run(projectId, identity, access);
  return { machine: hostname(), projectId, identity, access };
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
        "SELECT identity,access FROM remote_permissions WHERE project_id=?",
      )
      .get(p);
    requireState(
      permission &&
        message?.version === 1 &&
        message.projectId === p &&
        message.identity === permission.identity &&
        active(store).activeRevision,
      "Invalid bridge identity, protocol or project.",
    );
    const start = permission.access === "start";
    let receipt;
    if (message.action === "start") {
      const data = message.request;
      requireState(
        start &&
          data?.command === "start" &&
          data.projectId === p &&
          data.version === 1,
        "Start permission required.",
      );
      receipt = submit(store, core, data);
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
    return {
      version: 1,
      projectId: p,
      identity: message.identity,
      machine: hostname(),
      capabilities: start ? ["status", "start"] : ["status"],
      revision: active(store).activeRevision,
      base: git(store.projectRoot, "rev-parse", "HEAD"),
      runs,
      receipt,
      at: new Date(store.now()).toISOString(),
    };
  });
  if (result.receipt) dispatch(store, result.receipt.runId);
  return result;
}
// A local association never grants access or makes an SSH request.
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
    .run(store.projectId, hostname(), name, project, identity);
  requireState(
    result.changes === 1,
    "Enrollment changed or already linked. Refresh Machines.",
  );
  return { linked: name };
}

export function destinations(store: Store) {
  return store.db
    .prepare(
      `SELECT d.name,d.target,d.project,d.cached,l.name AS linked
       FROM destinations d LEFT JOIN project_destinations l
       ON l.machine=d.machine AND l.name=d.name AND l.project_id=?
       WHERE d.machine=? ORDER BY d.name`,
    )
    .all(store.projectId, hostname())
    .map((r) => ({
      name: r.name,
      target: r.target,
      projectId: r.project,
      linked: !!r.linked,
      snapshot: JSON.parse(String(r.cached)),
    }));
}

export function remote(
  store: Store,
  core: Core,
  args: string[],
  transport: Transport = ssh,
  read = () => JSON.parse(readFileSync(0, "utf8")),
) {
  const [action, key, host, project, token] = args;
  if (action === "serve" && args.length === 1)
    return serve(store, core, read());
  if (!action || action === "list") return destinations(store);
  const name = id(key),
    machine = hostname();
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
      ? args.length === 5 && typeof host === "string" && hostAlias.test(host)
      : args.length === 2 && (action === "status" || action === "start"),
    "Use remote enroll NAME SSH_ALIAS PROJECT_ID IDENTITY, status NAME, start NAME or remove NAME.",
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
  const previous = row ? JSON.parse(String(row.cached)) : null;
  const starting = action === "start";
  const message: Message = {
    version: 1,
    projectId,
    identity,
    action: starting ? "start" : "status",
  };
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
    if (enroll || starting)
      throw new CommandError(
        "unavailable",
        starting
          ? "Unknown delivery. Reconnect using the identical request and ID."
          : "Destination unavailable.",
      );
    return { ...previous, stale: true, capabilities: [] };
  }
  requireState(
    reply.version === 1 &&
      reply.identity === identity &&
      reply.projectId === projectId &&
      typeof reply.machine === "string" &&
      (!previous || previous.machine === reply.machine) &&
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
      (s: unknown) => s === "start" || s === "status",
    ),
    revision: id(reply.revision),
    base: id(reply.base),
    at: new Date(reply.at).toISOString(),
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
