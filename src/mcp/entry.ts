import { hash } from "../digest.ts";

export type McpAuth = { header: string; scheme?: string; secret: string };

export type McpEntry = {
  command?: string;
  args?: string[];
  env?: Record<string, string>;
  url?: string;
  headers?: Record<string, string>;
  "x-herdr-tools"?: string[];
  "x-herdr-auth"?: McpAuth;
  [key: `x-${string}`]: unknown;
};

export type McpServer = {
  name: string;
  transport: "command" | "url";
  command?: string;
  args: string[];
  env: Record<string, string>;
  url?: string;
  headers: Record<string, string>;
  tools: string[];
  auth?: McpAuth;
  secrets: string[];
  digest: string;
};

const toolName = /^[A-Za-z0-9_.:-]{1,128}$/;
const headerName = /^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/;

export const serverName = /^[A-Za-z0-9_-]{1,64}$/;

export function entryProblem(
  entry: McpEntry,
  secrets: readonly string[],
  name?: string,
): { path: string; message: string } | undefined {
  if (name !== undefined && !serverName.test(name))
    return {
      path: "",
      message: "Name the server with letters, digits, dashes or underscores.",
    };
  const tools = entry["x-herdr-tools"];
  if (!Array.isArray(tools) || !tools.length)
    return {
      path: "/x-herdr-tools",
      message: "List the tools the worker may call in x-herdr-tools.",
    };
  const bad = tools.findIndex(
    (t) => typeof t !== "string" || !toolName.test(t),
  );
  if (bad >= 0)
    return {
      path: "/x-herdr-tools/" + bad,
      message: "Use a tool name the server reports.",
    };
  if (new Set(tools).size !== tools.length)
    return { path: "/x-herdr-tools", message: "List each tool once." };
  const auth = entry["x-herdr-auth"];
  if (auth !== undefined) {
    if (!entry.url)
      return {
        path: "/x-herdr-auth",
        message:
          "Use x-herdr-auth only with url. Command servers receive the worker's secrets as environment variables.",
      };
    if (
      !auth ||
      typeof auth !== "object" ||
      typeof auth.header !== "string" ||
      !headerName.test(auth.header) ||
      typeof auth.secret !== "string" ||
      (auth.scheme !== undefined && typeof auth.scheme !== "string") ||
      Object.keys(auth).some((k) => !["header", "scheme", "secret"].includes(k))
    )
      return {
        path: "/x-herdr-auth",
        message: "Give x-herdr-auth a header, an optional scheme and a secret.",
      };
    if (!secrets.includes(auth.secret))
      return {
        path: "/x-herdr-auth/secret",
        message: "List " + auth.secret + " in the worker's secrets.",
      };
    if (
      Object.keys(entry.headers ?? {}).some(
        (h) => h.toLowerCase() === auth.header.toLowerCase(),
      )
    )
      return {
        path: "/headers",
        message:
          "Remove " + auth.header + " from headers. x-herdr-auth sets it.",
      };
  }
  const unknown = Object.keys(entry).find(
    (k) =>
      k.startsWith("x-herdr") && !["x-herdr-tools", "x-herdr-auth"].includes(k),
  );
  if (unknown)
    return {
      path: "/" + unknown,
      message: "Remove the unknown " + unknown + ".",
    };
  return undefined;
}

export function serverDigest(name: string, entry: McpEntry) {
  const pick = {
    name,
    command: entry.command ?? null,
    args: entry.args ?? [],
    env: sorted(entry.env),
    url: entry.url ?? null,
    headers: sorted(entry.headers),
    tools: entry["x-herdr-tools"] ?? [],
    auth: entry["x-herdr-auth"]
      ? {
          header: entry["x-herdr-auth"].header,
          scheme: entry["x-herdr-auth"].scheme ?? null,
          secret: entry["x-herdr-auth"].secret,
        }
      : null,
  };
  return hash(JSON.stringify(pick));
}

function sorted(map?: Record<string, string>) {
  return Object.fromEntries(
    Object.entries(map ?? {}).sort(([a], [b]) => a.localeCompare(b)),
  );
}

export function toServer(
  name: string,
  entry: McpEntry,
  secrets: readonly string[],
): McpServer {
  return {
    name,
    transport: entry.url ? "url" : "command",
    command: entry.command,
    args: entry.args ?? [],
    env: entry.env ?? {},
    url: entry.url,
    headers: entry.headers ?? {},
    tools: [...(entry["x-herdr-tools"] ?? [])],
    auth: entry["x-herdr-auth"],
    secrets: entry.url
      ? entry["x-herdr-auth"]
        ? [entry["x-herdr-auth"].secret]
        : []
      : [...secrets],
    digest: serverDigest(name, entry),
  };
}

export function serverMap(
  servers: Record<string, McpEntry> | undefined,
  secrets: readonly string[],
) {
  return Object.entries(servers ?? {})
    .map(([name, entry]) => toServer(name, entry, secrets))
    .sort((a, b) => a.name.localeCompare(b.name));
}
