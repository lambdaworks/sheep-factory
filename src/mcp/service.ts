import { homedir } from "node:os";
import { CommandError } from "../contract.ts";
import { workflowWorkers } from "../delivery/policy.ts";
import type { Manifest } from "../factory/resolve.ts";
import { showFactory } from "../factory/revisions.ts";
import type { Store } from "../storage/store.ts";
import {
  approve,
  type Readiness,
  readiness,
  readinessText,
  recordProbe,
  revoke,
  workerServers,
} from "./approvals.ts";
import { type Context, probe } from "./connect.ts";
import {
  readCredential,
  removeCredential,
  updateCredential,
} from "./credentials.ts";
import {
  entryProblem,
  type McpEntry,
  type McpServer,
  toServer,
} from "./entry.ts";
import { discover, type FoundServer } from "./harnesses.ts";
import { signIn } from "./oauth.ts";

type ManifestLike = Parameters<typeof workerServers>[0];

function manifestServers(store: Store) {
  const { manifest } = showFactory(store);
  const m = manifest as unknown as ManifestLike;
  const servers = workerServers(m);
  const users = new Map<string, string[]>();
  for (const [worker, w] of Object.entries(m.workers))
    for (const s of w.mcp ?? [])
      users.set(s.name, [...(users.get(s.name) ?? []), worker]);
  let flow = new Set<string>();
  try {
    flow = new Set(workflowWorkers(manifest as unknown as Manifest));
  } catch {}
  return { servers, users, flow };
}

function find(store: Store, name: unknown) {
  if (typeof name !== "string")
    throw new CommandError("invalid", "Name an MCP server.");
  const { servers } = manifestServers(store);
  const server = servers.find((s) => s.name === name);
  if (!server)
    throw new CommandError(
      "not_found",
      "No worker uses an MCP server named " + name + ".",
    );
  return server;
}

function context(store: Store): Context {
  return {
    storeRoot: store.root,
    scope: store.projectId,
    cwd: store.projectRoot,
  };
}

export function describe(
  store: Store,
  server: McpServer,
  workers: string[] = [],
) {
  const r = readiness(store, server);
  const credential = readCredential(store.root, store.projectId, server.name);
  return {
    name: server.name,
    transport: server.transport,
    command: server.command ?? null,
    args: server.args,
    env: Object.keys(server.env),
    url: server.url ?? null,
    headers: Object.keys(server.headers),
    tools: server.tools,
    auth: server.auth
      ? { header: server.auth.header, secret: server.auth.secret }
      : null,
    secrets: server.secrets.map((s) => ({
      name: s,
      set: !!credential.secrets[s],
    })),
    signedIn: !!credential.oauth,
    workers,
    state: r.state,
    label: readinessText[r.state],
    detail: r.detail,
    probedAt: r.probedAt,
  };
}

export function listServers(store: Store) {
  const { servers, users, flow } = manifestServers(store);
  return servers.map((s) => {
    const workers = users.get(s.name) ?? [];
    return {
      ...describe(store, s, workers),
      digest: s.digest,
      workflow: workers.some((w) => flow.has(w)),
    };
  });
}

export function machineReadiness(store: Store) {
  try {
    return manifestServers(store).servers.map((s) => ({
      name: s.name,
      state: readiness(store, s).state,
      digest: s.digest,
    }));
  } catch {
    return [];
  }
}

export async function checkServer(store: Store, name: unknown) {
  const server = find(store, name);
  const granted = readiness(store, server);
  if (granted.state === "approve")
    throw new CommandError(
      "conflict",
      "Approve " + server.name + " before checking it.",
    );
  const result = await probe(server, context(store));
  recordProbe(store, server, result);
  return describe(store, server);
}

export async function approveServer(
  store: Store,
  name: unknown,
  digest?: unknown,
) {
  const server = find(store, name);
  if (digest !== undefined && digest !== server.digest)
    throw new CommandError(
      "stale",
      "The server entry changed. Review it again.",
    );
  approve(store, server);
  const result = await probe(server, context(store));
  recordProbe(store, server, result);
  return describe(store, server);
}

export function revokeServer(store: Store, name: unknown) {
  const server = find(store, name);
  revoke(store, server.name);
  return describe(store, server);
}

export async function setSecret(
  store: Store,
  name: unknown,
  secret: unknown,
  value: unknown,
) {
  const server = find(store, name);
  if (typeof secret !== "string" || !server.secrets.includes(secret))
    throw new CommandError("invalid", "Choose a secret this server uses.");
  if (
    typeof value !== "string" ||
    !value ||
    value.length > 16384 ||
    /[\r\n\0]/.test(value)
  )
    throw new CommandError("invalid", "Enter the secret value on one line.");
  updateCredential(store.root, store.projectId, server.name, (c) => ({
    ...c,
    secrets: { ...c.secrets, [secret]: value },
  }));
  if (readiness(store, server).state !== "approve")
    return checkServer(store, server.name);
  return describe(store, server);
}

export function forgetCredentials(store: Store, name: unknown) {
  const server = find(store, name);
  removeCredential(store.root, store.projectId, server.name);
  return describe(store, server);
}

export async function signInServer(
  store: Store,
  name: unknown,
  open?: (url: string) => void,
) {
  const server = find(store, name);
  if (server.transport !== "url" || server.auth)
    throw new CommandError("invalid", server.name + " doesn't use a sign-in.");
  const first = await probe(server, context(store));
  const token = await signIn({
    serverUrl: server.url!,
    challenge: first.challenge,
    open,
    clientName: "Sheep Factory",
  });
  updateCredential(store.root, store.projectId, server.name, (c) => ({
    ...c,
    oauth: token,
  }));
  if (readiness(store, server).state !== "approve")
    return checkServer(store, server.name);
  return describe(store, server);
}

export function storeCredential(
  store: Store,
  name: unknown,
  credential: { secrets?: Record<string, string>; oauth?: unknown },
) {
  const server = find(store, name);
  updateCredential(store.root, store.projectId, server.name, (c) => ({
    secrets: { ...c.secrets, ...(credential.secrets ?? {}) },
    oauth: (credential.oauth as typeof c.oauth) ?? c.oauth,
  }));
  return describe(store, server);
}

export function harnessServers(store: Store, home = homedir()) {
  let declared = new Set<string>();
  try {
    declared = new Set(manifestServers(store).servers.map((s) => s.name));
  } catch {}
  return discover(home, store.projectRoot).map((f) =>
    found(f, declared.has(f.name)),
  );
}

function found(f: FoundServer, added: boolean) {
  return {
    name: f.name,
    sources: f.sources,
    variants: f.variants,
    transport: f.entry.url ? "url" : "command",
    command: f.entry.command ?? null,
    args: f.entry.args ?? [],
    url: f.entry.url ?? null,
    env: Object.keys(f.entry.env ?? {}),
    headers: Object.keys(f.entry.headers ?? {}),
    secrets: f.secrets.map((s) => ({
      name: s.name,
      where: s.where,
      key: s.key,
    })),
    added,
  };
}

export function portableEntry(f: FoundServer) {
  const env: Record<string, string> = {};
  const headers: Record<string, string> = {};
  const secretKeys = new Set(f.secrets.map((s) => s.where + ":" + s.key));
  for (const [k, v] of Object.entries(f.entry.env ?? {}))
    if (!secretKeys.has("env:" + k)) env[k] = v;
  for (const [k, v] of Object.entries(f.entry.headers ?? {}))
    if (!secretKeys.has("header:" + k)) headers[k] = v;
  const entry: McpEntry = f.entry.url
    ? { url: f.entry.url, ...(Object.keys(headers).length ? { headers } : {}) }
    : {
        command: f.entry.command,
        ...(f.entry.args?.length ? { args: f.entry.args } : {}),
        ...(Object.keys(env).length ? { env } : {}),
      };
  const header = f.secrets.find((s) => s.where === "header");
  if (f.entry.url && header)
    entry["x-herdr-auth"] = {
      header: header.key.replace(/ Bearer$/, ""),
      ...(/ Bearer$/.test(header.key) ? { scheme: "Bearer" } : {}),
      secret: header.name,
    };
  return entry;
}

export type Draft = {
  name: string;
  entry: McpEntry;
  secrets: Record<string, string>;
};

export function draftFromHarness(
  store: Store,
  name: unknown,
  home = homedir(),
): Draft {
  const f = discover(home, store.projectRoot).find((x) => x.name === name);
  if (!f)
    throw new CommandError(
      "not_found",
      "No harness on this Mac has " + String(name) + ".",
    );
  const secrets: Record<string, string> = {};
  for (const s of f.secrets) if (s.value) secrets[s.name] = s.value;
  return { name: f.name, entry: portableEntry(f), secrets };
}

export function customDraft(input: Record<string, unknown>): Draft {
  const name = String(input.name ?? "");
  const list = (v: unknown) =>
    Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
  const map = (v: unknown) =>
    v && typeof v === "object" && !Array.isArray(v)
      ? (Object.fromEntries(
          Object.entries(v).filter(([, x]) => typeof x === "string"),
        ) as Record<string, string>)
      : {};
  const entry: McpEntry =
    typeof input.url === "string" && input.url
      ? {
          url: input.url,
          ...(Object.keys(map(input.headers)).length
            ? { headers: map(input.headers) }
            : {}),
        }
      : {
          command: String(input.command ?? ""),
          ...(list(input.args).length ? { args: list(input.args) } : {}),
          ...(Object.keys(map(input.env)).length
            ? { env: map(input.env) }
            : {}),
        };
  if (entry.url && !/^https?:\/\//.test(entry.url))
    throw new CommandError("invalid", "Use an http or https URL.");
  if (!entry.url && !entry.command)
    throw new CommandError("invalid", "Enter a command or a URL.");
  if (input.auth && typeof input.auth === "object")
    entry["x-herdr-auth"] = input.auth as never;
  return { name, entry, secrets: map(input.secrets) };
}

export async function probeDraft(store: Store, draft: Draft) {
  const secretNames = Object.keys(draft.secrets);
  const problem = entryProblem(
    { ...draft.entry, "x-herdr-tools": ["probe"] },
    secretNames,
    draft.name,
  );
  if (problem) throw new CommandError("invalid", problem.message);
  const server = toServer(
    draft.name,
    { ...draft.entry, "x-herdr-tools": [] },
    secretNames,
  );
  const scope = "draft:" + store.projectId;
  updateCredential(store.root, scope, draft.name, (c) => ({
    ...c,
    secrets: draft.secrets,
  }));
  try {
    const result = await probe(server, {
      storeRoot: store.root,
      scope,
      cwd: store.projectRoot,
    });
    return {
      ok: result.ok,
      state: result.state,
      detail: result.detail,
      tools: result.tools.map((t) => ({
        name: t.name,
        description: (t.description ?? "").slice(0, 300),
        changes: changesState(t),
      })),
    };
  } finally {
    removeCredential(store.root, scope, draft.name);
  }
}

function changesState(t: {
  name: string;
  annotations?: { readOnlyHint?: boolean; destructiveHint?: boolean };
}) {
  const a = (
    t as { annotations?: { readOnlyHint?: boolean; destructiveHint?: boolean } }
  ).annotations;
  if (a?.readOnlyHint) return false;
  if (a?.destructiveHint) return true;
  return /delete|remove|destroy|deploy|drop|reset|set_|update|create|write|send|publish/i.test(
    t.name,
  );
}

export function keepSecrets(
  store: Store,
  name: string,
  secrets: Record<string, string>,
) {
  if (!Object.keys(secrets).length) return;
  updateCredential(store.root, store.projectId, name, (c) => ({
    ...c,
    secrets: { ...c.secrets, ...secrets },
  }));
}

const states = ["ready", "approve", "token", "signin", "missing", "unchecked"];

export function remoteReadiness(list: unknown) {
  if (!Array.isArray(list)) return [];
  return list.slice(0, 64).flatMap((item) => {
    const r = item as Record<string, unknown> | null;
    if (
      !r ||
      typeof r.name !== "string" ||
      !/^[A-Za-z0-9_-]{1,64}$/.test(r.name) ||
      typeof r.state !== "string" ||
      !states.includes(r.state)
    )
      return [];
    return [
      {
        name: r.name,
        state: r.state as Readiness,
        label: readinessText[r.state as Readiness],
        ...(typeof r.digest === "string" && /^[a-f0-9]{64}$/.test(r.digest)
          ? { digest: r.digest }
          : {}),
      },
    ];
  });
}

export async function mcpOperation(store: Store, request: unknown) {
  const r = (request ?? {}) as Record<string, unknown>;
  const pick = (s: ReturnType<typeof describe>) => ({
    name: s.name,
    state: s.state,
    digest: find(store, s.name).digest,
  });
  switch (r.op) {
    case "approve":
      return pick(await approveServer(store, r.name, r.digest));
    case "revoke":
      return pick(revokeServer(store, r.name));
    case "check":
      return pick(await checkServer(store, r.name));
    case "secret":
      return pick(await setSecret(store, r.name, r.secret, r.value));
    case "forget":
      return pick(forgetCredentials(store, r.name));
    case "credential": {
      const server = find(store, r.name);
      if (server.transport !== "url" || server.auth)
        throw new CommandError(
          "invalid",
          server.name + " doesn't use a sign-in.",
        );
      const t = r.oauth as Record<string, unknown> | undefined;
      if (
        !t ||
        typeof t.accessToken !== "string" ||
        typeof t.tokenEndpoint !== "string" ||
        typeof t.clientId !== "string" ||
        typeof t.resource !== "string"
      )
        throw new CommandError("invalid", "Send a complete sign-in.");
      storeCredential(store, server.name, { oauth: t });
      if (readiness(store, server).state !== "approve")
        return pick(await checkServer(store, server.name));
      return pick(describe(store, server));
    }
    default:
      throw new CommandError("invalid", "Unknown MCP operation.");
  }
}

export async function remoteSignIn(store: Store, name: unknown) {
  const server = find(store, name);
  if (server.transport !== "url" || server.auth)
    throw new CommandError("invalid", server.name + " doesn't use a sign-in.");
  const first = await probe(server, context(store));
  return signIn({
    serverUrl: server.url!,
    challenge: first.challenge,
    clientName: "Sheep Factory",
  });
}
