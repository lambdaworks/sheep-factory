import { CommandError } from "../contract.ts";
import type { Store } from "../storage/store.ts";
import { credentialState, readCredential } from "./credentials.ts";
import type { McpServer } from "./entry.ts";
import { needs, type ProbeResult } from "./connect.ts";

export type Readiness =
  "ready" | "approve" | "token" | "signin" | "missing" | "unchecked";

export const readinessText: Record<Readiness, string> = {
  ready: "Ready",
  approve: "Needs approval",
  token: "Needs token",
  signin: "Needs sign-in",
  missing: "Not installed",
  unchecked: "Not checked",
};

type ManifestLike = {
  workers: Record<string, { mcp?: McpServer[] }>;
};

export function workerServers(
  manifest: ManifestLike,
  names?: readonly string[],
) {
  const found = new Map<string, McpServer>();
  for (const [worker, w] of Object.entries(manifest.workers)) {
    if (names && !names.includes(worker)) continue;
    for (const s of w.mcp ?? []) {
      const prior = found.get(s.name);
      if (prior && prior.digest !== s.digest)
        throw new CommandError(
          "conflict",
          "Workers declare different MCP servers named " +
            s.name +
            ". Use one entry or rename one.",
        );
      found.set(s.name, s);
    }
  }
  return [...found.values()].sort((a, b) => a.name.localeCompare(b.name));
}

export function approval(store: Store, server: McpServer) {
  return (store.db
    .prepare(
      "SELECT digest, approved_at FROM mcp_approvals WHERE project_id=? AND server=? ORDER BY digest=? DESC, approved_at DESC LIMIT 1",
    )
    .get(store.projectId, server.name, server.digest) ?? undefined) as
    | { digest: string; approved_at: number }
    | undefined;
}

export function approve(store: Store, server: McpServer) {
  store.db
    .prepare(
      "INSERT OR REPLACE INTO mcp_approvals(project_id,server,digest,approved_at) VALUES (?,?,?,?)",
    )
    .run(store.projectId, server.name, server.digest, store.now());
}

export function revoke(store: Store, name: string) {
  store.db
    .prepare("DELETE FROM mcp_approvals WHERE project_id=? AND server=?")
    .run(store.projectId, name);
}

export function recordProbe(
  store: Store,
  server: McpServer,
  result: ProbeResult,
) {
  store.db
    .prepare(
      "INSERT OR REPLACE INTO mcp_probes(project_id,server,digest,ok,state,detail,tools,probed_at) VALUES (?,?,?,?,?,?,?,?)",
    )
    .run(
      store.projectId,
      server.name,
      server.digest,
      result.ok ? 1 : 0,
      result.state,
      result.detail.slice(0, 500),
      JSON.stringify(result.tools.map((t) => t.name).slice(0, 500)),
      store.now(),
    );
}

export function lastProbe(store: Store, server: McpServer) {
  const row = store.db
    .prepare(
      "SELECT digest, ok, state, detail, tools, probed_at FROM mcp_probes WHERE project_id=? AND server=? AND digest=?",
    )
    .get(store.projectId, server.name, server.digest) as
    | {
        digest: string;
        ok: number;
        state: string;
        detail: string;
        tools: string;
        probed_at: number;
      }
    | undefined;
  if (!row || row.digest !== server.digest) return undefined;
  return {
    ok: row.ok === 1,
    state: row.state,
    detail: row.detail,
    tools: JSON.parse(row.tools) as string[],
    at: row.probed_at,
  };
}

export function readiness(store: Store, server: McpServer) {
  const granted = approval(store, server);
  const credential = readCredential(store.root, store.projectId, server.name);
  const cred = credentialState(credential, needs(server));
  const probe = lastProbe(store, server);
  let state: Readiness;
  let detail = "";
  if (!granted || granted.digest !== server.digest) {
    state = "approve";
    detail = granted ? "The entry changed since you approved it." : "";
  } else if (cred.state === "token") {
    state = "token";
    detail = "Add " + cred.missing.join(", ") + ".";
  } else if (cred.state === "signin") state = "signin";
  else if (!probe) state = "unchecked";
  else if (probe.ok) state = "ready";
  else {
    state =
      probe.state === "signin"
        ? "signin"
        : probe.state === "token"
          ? "token"
          : "missing";
    detail = probe.detail;
  }
  return {
    name: server.name,
    digest: server.digest,
    transport: server.transport,
    state,
    detail,
    probedAt: probe?.at ?? null,
  };
}

export function blockingServer(store: Store, servers: readonly McpServer[]) {
  for (const s of servers) {
    const r = readiness(store, s);
    if (r.state === "approve" || r.state === "token" || r.state === "signin")
      return r;
    if (r.state === "missing") return r;
  }
  return undefined;
}

export function requireMcp(store: Store, servers: readonly McpServer[]) {
  const r = blockingServer(store, servers);
  if (!r) return;
  const what = {
    approve: "isn't approved",
    token: "needs a token",
    signin: "needs a sign-in",
    missing: "isn't working",
  }[r.state as "approve" | "token" | "signin" | "missing"];
  throw new CommandError(
    "conflict",
    "MCP server " +
      r.name +
      " " +
      what +
      " on this machine." +
      (r.detail ? " " + r.detail : ""),
  );
}
