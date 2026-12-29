import { type ChildProcess, spawn } from "node:child_process";
import { homedir } from "node:os";
import { join } from "node:path";

export const protocolVersion = "2025-06-18";

export type Rpc = {
  jsonrpc: "2.0";
  id?: number | string | null;
  method?: string;
  params?: unknown;
  result?: unknown;
  error?: { code: number; message: string; data?: unknown };
};

export type Tool = {
  name: string;
  description?: string;
  inputSchema?: unknown;
};

export class McpError extends Error {
  kind: "start" | "auth" | "protocol" | "timeout";
  status?: number;
  challenge?: string;
  constructor(
    kind: McpError["kind"],
    message: string,
    extra: { status?: number; challenge?: string } = {},
  ) {
    super(message);
    this.kind = kind;
    this.status = extra.status;
    this.challenge = extra.challenge;
  }
}

export interface Connection {
  request(method: string, params?: unknown, timeoutMs?: number): Promise<Rpc>;
  notify(method: string, params?: unknown): Promise<void>;
  close(): void;
}

export function serverPath(extra?: string) {
  const home = homedir();
  const dirs = [
    ...(extra ?? process.env.PATH ?? "").split(":"),
    "/opt/homebrew/bin",
    "/usr/local/bin",
    join(home, ".local/bin"),
    join(home, ".bun/bin"),
    join(home, ".cargo/bin"),
    "/usr/bin",
    "/bin",
    "/usr/sbin",
    "/sbin",
  ].filter(Boolean);
  return [...new Set(dirs)].join(":");
}

export function stdioConnection(options: {
  command: string;
  args: string[];
  env: Record<string, string>;
  cwd: string;
  onStderr?: (chunk: string) => void;
}): Connection {
  const env: Record<string, string> = {};
  for (const [k, v] of Object.entries(process.env))
    if (v !== undefined && !k.startsWith("SHEEP_FACTORY")) env[k] = v;
  env.PATH = serverPath(env.PATH);
  Object.assign(env, options.env);
  let child: ChildProcess;
  try {
    child = spawn(options.command, options.args, {
      cwd: options.cwd,
      env,
      stdio: ["pipe", "pipe", "pipe"],
      detached: false,
    });
  } catch (e) {
    throw new McpError("start", (e as Error).message);
  }
  const waiting = new Map<number | string, (m: Rpc) => void>();
  let failed: McpError | undefined;
  let buffer = "",
    next = 1;
  const fail = (error: McpError) => {
    failed ??= error;
    for (const [id, resolve] of waiting) {
      resolve({
        jsonrpc: "2.0",
        id,
        error: { code: -32000, message: error.message },
      });
    }
    waiting.clear();
  };
  child.on("error", (e) => fail(new McpError("start", e.message)));
  child.on("exit", (code, signal) =>
    fail(
      new McpError("start", "The server exited (" + (signal ?? code) + ")."),
    ),
  );
  child.stderr?.setEncoding("utf8");
  child.stderr?.on("data", (d: string) => options.onStderr?.(d));
  child.stdout?.setEncoding("utf8");
  child.stdout?.on("data", (d: string) => {
    buffer += d;
    let i: number;
    while ((i = buffer.indexOf("\n")) >= 0) {
      const line = buffer.slice(0, i).trim();
      buffer = buffer.slice(i + 1);
      if (!line) continue;
      let message: Rpc;
      try {
        message = JSON.parse(line);
      } catch {
        continue;
      }
      if (message.id !== undefined && message.id !== null && !message.method) {
        waiting.get(message.id)?.(message);
        waiting.delete(message.id);
      } else if (message.method && message.id !== undefined) {
        child.stdin?.write(
          JSON.stringify({
            jsonrpc: "2.0",
            id: message.id,
            error: { code: -32601, message: "Not supported" },
          }) + "\n",
        );
      }
    }
  });
  const write = (m: Rpc) => {
    if (failed) throw failed;
    child.stdin?.write(JSON.stringify(m) + "\n");
  };
  return {
    request(method, params, timeoutMs = 60000) {
      return new Promise((resolve, reject) => {
        if (failed) return reject(failed);
        const id = next++;
        const timer = setTimeout(() => {
          waiting.delete(id);
          reject(new McpError("timeout", method + " did not answer in time."));
        }, timeoutMs);
        waiting.set(id, (m) => {
          clearTimeout(timer);
          if (failed && m.error) reject(failed);
          else resolve(m);
        });
        try {
          write({ jsonrpc: "2.0", id, method, params });
        } catch (e) {
          clearTimeout(timer);
          waiting.delete(id);
          reject(e);
        }
      });
    },
    async notify(method, params) {
      write({ jsonrpc: "2.0", method, params });
    },
    close() {
      fail(new McpError("start", "Closed."));
      if (child.exitCode === null) child.kill("SIGTERM");
      setTimeout(() => {
        if (child.exitCode === null) child.kill("SIGKILL");
      }, 2000).unref();
    },
  };
}

async function readSse(response: Response, id: number) {
  const text = await response.text();
  let found: Rpc | undefined;
  for (const block of text.split(/\r?\n\r?\n/)) {
    const data = block
      .split(/\r?\n/)
      .filter((l) => l.startsWith("data:"))
      .map((l) => l.slice(5).trimStart())
      .join("\n");
    if (!data) continue;
    try {
      const m = JSON.parse(data) as Rpc;
      if (m.id === id) found = m;
    } catch {}
  }
  return found;
}

export function httpConnection(options: {
  url: string;
  headers:
    | Record<string, string>
    | (() => Promise<Record<string, string>> | Record<string, string>);
}): Connection {
  let session: string | undefined;
  let next = 1;
  const post = async (body: Rpc, timeoutMs: number) => {
    const headers: Record<string, string> = {
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
      "mcp-protocol-version": protocolVersion,
      ...(typeof options.headers === "function"
        ? await options.headers()
        : options.headers),
    };
    if (session) headers["mcp-session-id"] = session;
    let response: Response;
    try {
      response = await fetch(options.url, {
        method: "POST",
        headers,
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(timeoutMs),
        redirect: "error",
      });
    } catch (e) {
      const err = e as Error;
      throw new McpError(
        err.name === "TimeoutError" ? "timeout" : "start",
        err.name === "TimeoutError"
          ? (body.method ?? "request") + " did not answer in time."
          : "The server could not be reached.",
      );
    }
    if (response.status === 401 || response.status === 403)
      throw new McpError("auth", "The server needs a sign-in or a token.", {
        status: response.status,
        challenge: response.headers.get("www-authenticate") ?? undefined,
      });
    const sid = response.headers.get("mcp-session-id");
    if (sid) session = sid;
    return response;
  };
  return {
    async request(method, params, timeoutMs = 60000) {
      const id = next++;
      const response = await post(
        { jsonrpc: "2.0", id, method, params },
        timeoutMs,
      );
      if (!response.ok)
        throw new McpError(
          "protocol",
          "The server answered " + response.status + ".",
          {
            status: response.status,
          },
        );
      const type = response.headers.get("content-type") ?? "";
      const message = type.includes("text/event-stream")
        ? await readSse(response, id)
        : ((await response.json().catch(() => undefined)) as Rpc | undefined);
      if (!message)
        throw new McpError("protocol", "The server sent no answer.");
      return message;
    },
    async notify(method, params) {
      const response = await post({ jsonrpc: "2.0", method, params }, 15000);
      await response.body?.cancel();
    },
    close() {
      if (!session) return;
      fetch(options.url, {
        method: "DELETE",
        headers: { "mcp-session-id": session },
        signal: AbortSignal.timeout(3000),
      }).catch(() => {});
    },
  };
}

export async function initialize(c: Connection, timeoutMs = 30000) {
  const init = await c.request(
    "initialize",
    {
      protocolVersion,
      capabilities: {},
      clientInfo: { name: "sheep-factory", version: "1" },
    },
    timeoutMs,
  );
  if (init.error) throw new McpError("protocol", init.error.message);
  await c.notify("notifications/initialized");
  return init.result as { protocolVersion?: string; serverInfo?: unknown };
}

export async function listTools(c: Connection, timeoutMs = 30000) {
  const tools: Tool[] = [];
  let cursor: string | undefined;
  for (let page = 0; page < 50; page++) {
    const m = await c.request(
      "tools/list",
      cursor ? { cursor } : {},
      timeoutMs,
    );
    if (m.error) throw new McpError("protocol", m.error.message);
    const r = m.result as { tools?: Tool[]; nextCursor?: string };
    tools.push(...(r.tools ?? []));
    if (!r.nextCursor) break;
    cursor = r.nextCursor;
  }
  return tools;
}
