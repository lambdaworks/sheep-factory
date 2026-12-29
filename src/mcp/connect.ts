import {
  type Connection,
  httpConnection,
  initialize,
  listTools,
  McpError,
  stdioConnection,
  type Tool,
} from "./client.ts";
import {
  type Credential,
  readCredential,
  updateCredential,
} from "./credentials.ts";
import type { McpServer } from "./entry.ts";
import { expiresSoon, refresh } from "./oauth.ts";

export type Context = { storeRoot: string; scope: string; cwd: string };

export function needs(server: McpServer) {
  return {
    secrets: server.secrets,
    oauth:
      server.transport === "url" && !server.auth && hasNoStaticAuth(server),
  };
}

function hasNoStaticAuth(server: McpServer) {
  return !Object.keys(server.headers).some(
    (h) => h.toLowerCase() === "authorization",
  );
}

export function open(
  server: McpServer,
  ctx: Context,
  onStderr?: (s: string) => void,
): Connection {
  const credential = () =>
    readCredential(ctx.storeRoot, ctx.scope, server.name);
  if (server.transport === "command") {
    const c = credential();
    const env: Record<string, string> = { ...server.env };
    for (const s of server.secrets) {
      const v = c.secrets[s];
      if (v === undefined)
        throw new McpError(
          "auth",
          "Add the value of " + s + " on this machine.",
        );
      env[s] = v;
    }
    return stdioConnection({
      command: server.command!,
      args: server.args,
      env,
      cwd: ctx.cwd,
      onStderr,
    });
  }
  return httpConnection({
    url: server.url!,
    headers: async () => {
      const headers = { ...server.headers };
      let c: Credential = credential();
      if (server.auth) {
        const v = c.secrets[server.auth.secret];
        if (v === undefined)
          throw new McpError(
            "auth",
            "Add the value of " + server.auth.secret + " on this machine.",
          );
        headers[server.auth.header] = server.auth.scheme
          ? server.auth.scheme + " " + v
          : v;
      } else if (c.oauth) {
        if (expiresSoon(c.oauth)) {
          const next = await refresh(c.oauth);
          c = updateCredential(
            ctx.storeRoot,
            ctx.scope,
            server.name,
            (old) => ({
              ...old,
              oauth: next,
            }),
          );
        }
        headers.Authorization = "Bearer " + c.oauth!.accessToken;
      }
      return headers;
    },
  });
}

export type ProbeResult = {
  ok: boolean;
  state: "ready" | "missing" | "token" | "signin" | "tools";
  detail: string;
  tools: Tool[];
  challenge?: string;
};

export async function probe(
  server: McpServer,
  ctx: Context,
  timeoutMs = 120000,
): Promise<ProbeResult> {
  let c: Connection | undefined;
  let stderr = "";
  try {
    c = open(server, ctx, (s) => {
      stderr = (stderr + s).slice(-2000);
    });
    await initialize(c, timeoutMs);
    const tools = await listTools(c, timeoutMs);
    const names = new Set(tools.map((t) => t.name));
    const missing = server.tools.filter((t) => !names.has(t));
    if (missing.length && server.tools.length)
      return {
        ok: false,
        state: "tools",
        detail: "The server doesn't offer " + missing.join(", ") + ".",
        tools,
      };
    return { ok: true, state: "ready", detail: tools.length + " tools", tools };
  } catch (e) {
    const err = e as McpError;
    if (err.kind === "auth")
      return {
        ok: false,
        state: server.transport === "url" && !server.auth ? "signin" : "token",
        detail: err.message,
        tools: [],
        challenge: err.challenge,
      };
    const tail = stderr.trim().split("\n").at(-1)?.slice(0, 200);
    return {
      ok: false,
      state: "missing",
      detail:
        (server.transport === "command"
          ? "Couldn't start " + server.command
          : "Couldn't reach " + server.url) +
        ": " +
        (err.message || "unknown error") +
        (tail ? " " + tail : ""),
      tools: [],
    };
  } finally {
    c?.close();
  }
}
