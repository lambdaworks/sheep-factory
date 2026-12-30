import { createHash, timingSafeEqual } from "node:crypto";
import {
  appendFileSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import {
  createServer,
  type IncomingMessage,
  type ServerResponse,
} from "node:http";
import { isAbsolute, relative, resolve } from "node:path";
import {
  type Connection,
  initialize,
  listTools,
  protocolVersion,
  type Rpc,
  type Tool,
} from "./client.ts";
import { type Context, open } from "./connect.ts";
import type { McpServer } from "./entry.ts";
import { imageCollector } from "./images.ts";

export type BrokerConfig = {
  storeRoot: string;
  scope: string;
  root: string;
  token: string;
  log: string;
  ready: string;
  parent: number;
  servers: McpServer[];
};

export type CallRecord = {
  at: number;
  server: string;
  tool: string;
  bytes: number;
  digest: string;
  ms: number;
  outcome: "ok" | "error" | "refused";
  reason?: string;
  path?: string;
};

const pathKey =
  /(path|file|filename|dir|directory|folder|uri|url|cwd|root|target|destination|location)s?$/i;
const wholePath = /^(?:file:\/\/|~\/|\/|(?:\.\.\/)+)\S*$/;
const fileUri = /file:\/\/[^\s"'`<>|;,()[\]{}]+/g;

function candidates(value: unknown, key = "", out: string[] = []) {
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (
      !trimmed.includes("\n") &&
      (wholePath.test(trimmed) ||
        (pathKey.test(key) &&
          trimmed &&
          !/^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed)))
    )
      out.push(trimmed);
    for (const m of value.matchAll(fileUri)) out.push(m[0]);
  } else if (Array.isArray(value))
    for (const v of value) candidates(v, key, out);
  else if (value && typeof value === "object")
    for (const [k, v] of Object.entries(value)) candidates(v, k, out);
  return out;
}

export function outsidePath(root: string, args: unknown) {
  for (const raw of new Set(candidates(args))) {
    if (raw.startsWith("~")) return raw;
    let p = raw.startsWith("file://") ? decodeURIComponent(raw.slice(7)) : raw;
    if (!p) continue;
    p = isAbsolute(p) ? resolve(p) : resolve(root, p);
    if (p === "/dev/null") continue;
    let real = p;
    try {
      real = realpathSync(p);
    } catch {}
    const rel = relative(root, real);
    if (rel.startsWith("..") || isAbsolute(rel)) return raw;
  }
  return undefined;
}

type Upstream = { server: McpServer; connection: Connection; tools: Tool[] };

export async function startUpstreams(
  config: BrokerConfig,
  stderr: (s: string) => void,
) {
  const ctx: Context = {
    storeRoot: config.storeRoot,
    scope: config.scope,
    cwd: config.root,
  };
  const ups = new Map<string, Upstream>();
  for (const server of config.servers) {
    const connection = open(server, ctx, (s) =>
      stderr("[" + server.name + "] " + s),
    );
    try {
      await initialize(connection, 180000);
      const tools = await listTools(connection, 120000);
      const names = new Set(tools.map((t) => t.name));
      const missing = server.tools.filter((t) => !names.has(t));
      if (missing.length)
        throw Error(server.name + " doesn't offer " + missing.join(", ") + ".");
      ups.set(server.name, {
        server,
        connection,
        tools: tools.filter((t) => server.tools.includes(t.name)),
      });
    } catch (e) {
      connection.close();
      for (const u of ups.values()) u.connection.close();
      throw Error(
        "MCP server " +
          server.name +
          " isn't ready on this machine: " +
          (e as Error).message,
      );
    }
  }
  return ups;
}

function same(a: string, b: string) {
  const x = Buffer.from(a),
    y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

function reply(res: ServerResponse, status: number, body?: unknown) {
  if (body === undefined) {
    res.writeHead(status).end();
    return;
  }
  res
    .writeHead(status, { "content-type": "application/json" })
    .end(JSON.stringify(body));
}

export async function handle(
  ups: Map<string, Upstream>,
  config: Pick<BrokerConfig, "root" | "log">,
  name: string,
  message: Rpc,
  collect?: ReturnType<typeof imageCollector>,
): Promise<Rpc | undefined> {
  const up = ups.get(name);
  const id = message.id ?? null;
  if (message.id === undefined) return undefined;
  if (!up)
    return {
      jsonrpc: "2.0",
      id,
      error: { code: -32601, message: "Unknown server" },
    };
  const result = (r: unknown): Rpc => ({ jsonrpc: "2.0", id, result: r });
  switch (message.method) {
    case "initialize":
      return result({
        protocolVersion:
          (message.params as { protocolVersion?: string })?.protocolVersion ??
          protocolVersion,
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: "sheep-factory/" + name, version: "1" },
      });
    case "ping":
      return result({});
    case "tools/list":
      return result({ tools: up.tools });
    case "resources/list":
      return result({ resources: [] });
    case "resources/templates/list":
      return result({ resourceTemplates: [] });
    case "prompts/list":
      return result({ prompts: [] });
    case "tools/call": {
      const params = (message.params ?? {}) as {
        name?: string;
        arguments?: unknown;
      };
      const tool = String(params.name ?? "");
      const raw = JSON.stringify(params.arguments ?? {});
      const record: CallRecord = {
        at: Date.now(),
        server: name,
        tool,
        bytes: Buffer.byteLength(raw),
        digest: createHash("sha256").update(raw).digest("hex"),
        ms: 0,
        outcome: "ok",
      };
      const refuse = (reason: string, path?: string) => {
        record.outcome = "refused";
        record.reason = reason;
        if (path) record.path = path.slice(0, 500);
        appendFileSync(config.log, JSON.stringify(record) + "\n");
        return result({
          isError: true,
          content: [
            {
              type: "text",
              text: "Sheep Factory refused this call: " + reason,
            },
          ],
        });
      };
      if (!up.server.tools.includes(tool))
        return refuse("the tool " + tool + " isn't allowed for this worker.");
      const outside = outsidePath(config.root, params.arguments);
      if (outside)
        return refuse(
          "it names a path outside this run's worktree. Use files inside " +
            config.root +
            ".",
          outside,
        );
      const started = Date.now();
      try {
        const answer = await up.connection.request(
          "tools/call",
          { name: tool, arguments: params.arguments ?? {} },
          600000,
        );
        record.ms = Date.now() - started;
        record.outcome =
          answer.error || (answer.result as { isError?: boolean })?.isError
            ? "error"
            : "ok";
        if (record.outcome === "ok") collect?.(answer.result);
        appendFileSync(config.log, JSON.stringify(record) + "\n");
        return answer.error
          ? { jsonrpc: "2.0", id, error: answer.error }
          : result(answer.result);
      } catch (e) {
        record.ms = Date.now() - started;
        record.outcome = "error";
        record.reason = (e as Error).message.slice(0, 200);
        appendFileSync(config.log, JSON.stringify(record) + "\n");
        return {
          jsonrpc: "2.0",
          id,
          error: { code: -32000, message: (e as Error).message },
        };
      }
    }
    default:
      return {
        jsonrpc: "2.0",
        id,
        error: { code: -32601, message: "Not supported" },
      };
  }
}

async function body(req: IncomingMessage) {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const c of req) {
    size += (c as Buffer).length;
    if (size > 8 * 1024 * 1024) throw Error("Request too large.");
    chunks.push(c as Buffer);
  }
  return Buffer.concat(chunks).toString("utf8");
}

export async function serve(config: BrokerConfig, stderr: (s: string) => void) {
  const ups = await startUpstreams(config, stderr);
  const collect = imageCollector(config.log);
  const server = createServer(async (req, res) => {
    try {
      if (!same(req.headers.authorization ?? "", "Bearer " + config.token))
        return reply(res, 401);
      const name = decodeURIComponent(
        (req.url ?? "/").split("?")[0]!.replace(/^\/+/, ""),
      );
      if (req.method === "DELETE") return reply(res, 200);
      if (req.method !== "POST") return reply(res, 405);
      const parsed = JSON.parse(await body(req)) as Rpc | Rpc[];
      if (Array.isArray(parsed)) {
        const out = (
          await Promise.all(
            parsed.map((m) => handle(ups, config, name, m, collect)),
          )
        ).filter(Boolean);
        return out.length ? reply(res, 200, out) : reply(res, 202);
      }
      const answer = await handle(ups, config, name, parsed, collect);
      return answer ? reply(res, 200, answer) : reply(res, 202);
    } catch {
      return reply(res, 400, {
        jsonrpc: "2.0",
        id: null,
        error: { code: -32700, message: "Invalid request" },
      });
    }
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const port = (server.address() as { port: number }).port;
  const stop = () => {
    for (const u of ups.values()) u.connection.close();
    server.close();
  };
  return { port, stop };
}

async function main(configPath: string) {
  const config = JSON.parse(readFileSync(configPath, "utf8")) as BrokerConfig;
  rmSync(configPath, { force: true });
  const stderrLog = config.log + ".stderr";
  const stderr = (s: string) => {
    try {
      appendFileSync(stderrLog, s.slice(0, 4000));
    } catch {}
  };
  let stop = () => {};
  const exit = () => {
    stop();
    setTimeout(() => process.exit(0), 300).unref();
  };
  process.on("SIGTERM", exit);
  process.on("SIGINT", exit);
  setInterval(() => {
    try {
      process.kill(config.parent, 0);
    } catch {
      exit();
    }
  }, 2000).unref();
  try {
    const started = await serve(config, stderr);
    stop = started.stop;
    writeFileSync(config.ready, JSON.stringify({ port: started.port }), {
      mode: 0o600,
    });
    setInterval(() => {}, 1 << 30);
  } catch (e) {
    writeFileSync(
      config.ready,
      JSON.stringify({ error: (e as Error).message }),
      {
        mode: 0o600,
      },
    );
    process.exit(1);
  }
}

if (import.meta.url === "file://" + process.argv[1] && process.argv[2])
  await main(process.argv[2]);
