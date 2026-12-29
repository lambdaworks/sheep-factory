import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import type { McpEntry } from "./entry.ts";

export type FoundSecret = {
  name: string;
  where: "env" | "header";
  key: string;
  value?: string;
};

export type FoundServer = {
  name: string;
  entry: McpEntry;
  sources: string[];
  variants: number;
  secrets: FoundSecret[];
};

type Raw = Record<string, unknown>;
type Source = { harness: string; servers: Record<string, Raw> };

const secretKey = /token|secret|key|password|passwd|auth|cookie|credential/i;
const placeholder =
  /^\$\{(?:env:)?([A-Za-z_][A-Za-z0-9_]*)\}$|^\$([A-Za-z_][A-Za-z0-9_]*)$/;

export function stripJsonc(text: string) {
  let out = "",
    i = 0,
    quote = false;
  while (i < text.length) {
    const c = text[i]!,
      n = text[i + 1];
    if (quote) {
      out += c;
      if (c === "\\") {
        out += n ?? "";
        i += 2;
        continue;
      }
      if (c === '"') quote = false;
      i++;
    } else if (c === '"') {
      quote = true;
      out += c;
      i++;
    } else if (c === "/" && n === "/") {
      while (i < text.length && text[i] !== "\n") i++;
    } else if (c === "/" && n === "*") {
      i += 2;
      while (i < text.length && !(text[i] === "*" && text[i + 1] === "/")) i++;
      i += 2;
    } else {
      out += c;
      i++;
    }
  }
  return out.replace(/,(\s*[}\]])/g, "$1");
}

function readJson(path: string): Raw | undefined {
  if (!existsSync(path)) return undefined;
  try {
    const value = JSON.parse(stripJsonc(readFileSync(path, "utf8")));
    return value && typeof value === "object" ? value : undefined;
  } catch {
    return undefined;
  }
}

function tomlString(src: string, i: number): [string, number] {
  const q = src[i]!;
  if (src.startsWith(q.repeat(3), i)) {
    const end = src.indexOf(q.repeat(3), i + 3);
    const body = src.slice(i + 3, end < 0 ? src.length : end);
    return [
      (q === '"' ? unescape(body) : body).replace(/^\n/, ""),
      end < 0 ? src.length : end + 3,
    ];
  }
  let j = i + 1,
    body = "";
  while (j < src.length && src[j] !== q) {
    if (q === '"' && src[j] === "\\") {
      body += src.slice(j, j + 2);
      j += 2;
    } else body += src[j++];
  }
  return [q === '"' ? unescape(body) : body, j + 1];
}

function unescape(s: string) {
  return s.replace(/\\(u[0-9a-fA-F]{4}|U[0-9a-fA-F]{8}|.)/g, (_, e: string) => {
    if (e[0] === "u" || e[0] === "U")
      return String.fromCodePoint(parseInt(e.slice(1), 16));
    return (
      { n: "\n", t: "\t", r: "\r", '"': '"', "\\": "\\", b: "\b", f: "\f" }[
        e
      ] ?? e
    );
  });
}

function skip(src: string, i: number) {
  for (;;) {
    while (i < src.length && /[ \t\r\n,]/.test(src[i]!)) i++;
    if (src[i] !== "#") return i;
    while (i < src.length && src[i] !== "\n") i++;
  }
}

function tomlValue(src: string, i: number): [unknown, number] {
  i = skip(src, i);
  const c = src[i];
  if (c === '"' || c === "'") return tomlString(src, i);
  if (c === "[") {
    const list: unknown[] = [];
    i++;
    for (;;) {
      i = skip(src, i);
      if (src[i] === "]" || i >= src.length) return [list, i + 1];
      const [v, j] = tomlValue(src, i);
      list.push(v);
      i = j;
    }
  }
  if (c === "{") {
    const table: Raw = {};
    i++;
    for (;;) {
      i = skip(src, i);
      if (src[i] === "}" || i >= src.length) return [table, i + 1];
      const [key, j] = tomlKey(src, i);
      const eq = src.indexOf("=", j);
      const [v, k] = tomlValue(src, eq + 1);
      setPath(table, key, v);
      i = k;
    }
  }
  const m = /^[^\s,\]}#]+/.exec(src.slice(i))?.[0] ?? "";
  const v =
    m === "true"
      ? true
      : m === "false"
        ? false
        : /^[-+]?\d+(\.\d+)?$/.test(m)
          ? Number(m)
          : m;
  return [v, i + m.length];
}

function tomlKey(src: string, i: number): [string[], number] {
  const parts: string[] = [];
  for (;;) {
    while (src[i] === " " || src[i] === "\t") i++;
    if (src[i] === '"' || src[i] === "'") {
      const [s, j] = tomlString(src, i);
      parts.push(s);
      i = j;
    } else {
      const m = /^[A-Za-z0-9_-]+/.exec(src.slice(i))?.[0] ?? "";
      if (!m) return [parts, i];
      parts.push(m);
      i += m.length;
    }
    while (src[i] === " " || src[i] === "\t") i++;
    if (src[i] !== ".") return [parts, i];
    i++;
  }
}

function setPath(root: Raw, path: string[], value: unknown) {
  let t = root;
  for (const p of path.slice(0, -1)) {
    if (!t[p] || typeof t[p] !== "object") t[p] = {};
    t = t[p] as Raw;
  }
  t[path.at(-1)!] = value;
}

export function parseToml(src: string): Raw {
  const root: Raw = {};
  let table: string[] = [],
    i = 0;
  while (i < src.length) {
    i = skip(src, i);
    if (i >= src.length) break;
    if (src[i] === "[") {
      const array = src[i + 1] === "[";
      const [key, j] = tomlKey(src, i + (array ? 2 : 1));
      table = key;
      if (!array) setPath(root, key, getPath(root, key) ?? {});
      i = src.indexOf("\n", j);
      if (i < 0) break;
      continue;
    }
    const [key, j] = tomlKey(src, i);
    const eq = src.indexOf("=", j);
    if (!key.length || eq < 0) {
      i = src.indexOf("\n", i);
      if (i < 0) break;
      continue;
    }
    const [v, k] = tomlValue(src, eq + 1);
    setPath(root, [...table, ...key], v);
    i = k;
  }
  return root;
}

function getPath(root: Raw, path: string[]) {
  let t: unknown = root;
  for (const p of path)
    t = t && typeof t === "object" ? (t as Raw)[p] : undefined;
  return t;
}

const strings = (v: unknown) =>
  Array.isArray(v) && v.every((x) => typeof x === "string")
    ? (v as string[])
    : undefined;
const map = (v: unknown): Record<string, string> | undefined =>
  v && typeof v === "object" && !Array.isArray(v)
    ? (Object.fromEntries(
        Object.entries(v as Raw).filter(([, x]) => typeof x === "string"),
      ) as Record<string, string>)
    : undefined;

function normalize(raw: Raw, harness: string): McpEntry | undefined {
  if (harness === "opencode") {
    const cmd = strings(raw.command);
    if (raw.type === "remote" && typeof raw.url === "string")
      return { url: raw.url, headers: map(raw.headers) };
    if (cmd?.length)
      return { command: cmd[0], args: cmd.slice(1), env: map(raw.environment) };
    return undefined;
  }
  if (harness === "Zed" && raw.command && typeof raw.command === "object") {
    const c = raw.command as Raw;
    if (typeof c.path === "string")
      return { command: c.path, args: strings(c.args), env: map(c.env) };
  }
  const url = [raw.url, raw.httpUrl, raw.serverUrl].find(
    (v): v is string => typeof v === "string",
  );
  if (url) {
    const headers = { ...map(raw.headers), ...map(raw.http_headers) };
    if (typeof raw.bearer_token_env_var === "string")
      headers.Authorization = "Bearer ${" + raw.bearer_token_env_var + "}";
    return { url, headers };
  }
  if (typeof raw.command === "string")
    return { command: raw.command, args: strings(raw.args), env: map(raw.env) };
  return undefined;
}

function sources(home: string, repo?: string): Source[] {
  const out: Source[] = [];
  const add = (harness: string, servers: unknown) => {
    if (servers && typeof servers === "object" && !Array.isArray(servers))
      out.push({ harness, servers: servers as Record<string, Raw> });
  };
  const codex = join(home, ".codex/config.toml");
  if (existsSync(codex))
    try {
      add("Codex", parseToml(readFileSync(codex, "utf8")).mcp_servers);
    } catch {}
  const claude = readJson(join(home, ".claude.json"));
  add("Claude Code", claude?.mcpServers);
  if (repo) {
    const projects = (claude?.projects ?? {}) as Record<string, Raw>;
    add("Claude Code (project)", projects[repo]?.mcpServers);
    add(
      "Claude Code (.mcp.json)",
      readJson(join(repo, ".mcp.json"))?.mcpServers,
    );
    add(
      "Cursor (project)",
      readJson(join(repo, ".cursor/mcp.json"))?.mcpServers,
    );
    add("VS Code (project)", readJson(join(repo, ".vscode/mcp.json"))?.servers);
  }
  const support = join(home, "Library/Application Support");
  add(
    "Claude Desktop",
    readJson(join(support, "Claude/claude_desktop_config.json"))?.mcpServers,
  );
  add("Cursor", readJson(join(home, ".cursor/mcp.json"))?.mcpServers);
  add("Gemini CLI", readJson(join(home, ".gemini/settings.json"))?.mcpServers);
  for (const f of ["opencode.json", "opencode.jsonc"])
    add("opencode", readJson(join(home, ".config/opencode", f))?.mcp);
  add(
    "Zed",
    readJson(join(home, ".config/zed/settings.json"))?.context_servers,
  );
  add("VS Code", readJson(join(support, "Code/User/mcp.json"))?.servers);
  add(
    "Windsurf",
    readJson(join(home, ".codeium/windsurf/mcp_config.json"))?.mcpServers,
  );
  return out;
}

function upperName(s: string) {
  return s.replace(/[^A-Za-z0-9]+/g, "_").toUpperCase();
}

export function extractSecrets(name: string, entry: McpEntry) {
  const secrets: FoundSecret[] = [];
  const clean: McpEntry = { ...entry };
  const look = (value: string, key: string) =>
    placeholder.test(value.trim()) ||
    (secretKey.test(key) && value.trim().length > 0);
  if (entry.env) {
    const env: Record<string, string> = {};
    for (const [k, v] of Object.entries(entry.env)) {
      if (!look(v, k)) {
        env[k] = v;
        continue;
      }
      const ph = placeholder.exec(v.trim());
      secrets.push({
        name: upperName(k),
        where: "env",
        key: k,
        value: ph ? undefined : v,
      });
    }
    clean.env = Object.keys(env).length ? env : undefined;
  }
  if (entry.headers) {
    const headers: Record<string, string> = {};
    for (const [k, v] of Object.entries(entry.headers)) {
      const inner = /\$\{(?:env:)?([A-Za-z_][A-Za-z0-9_]*)\}/.exec(v);
      if (!inner && !secretKey.test(k)) {
        headers[k] = v;
        continue;
      }
      const bearer = /^bearer\s+/i.test(v);
      const literal = inner ? undefined : v.replace(/^bearer\s+/i, "");
      secrets.push({
        name: inner?.[1] ? upperName(inner[1]) : upperName(name) + "_TOKEN",
        where: "header",
        key: k + (bearer ? " Bearer" : ""),
        value: literal,
      });
    }
    clean.headers = Object.keys(headers).length ? headers : undefined;
  }
  for (const k of ["args", "env", "headers"] as const)
    if (clean[k] === undefined) delete clean[k];
  return { entry: clean, secrets };
}

export function discover(home = homedir(), repo?: string): FoundServer[] {
  const found = new Map<string, FoundServer & { keys: Set<string> }>();
  for (const { harness, servers } of sources(home, repo))
    for (const [name, raw] of Object.entries(servers)) {
      if (!raw || typeof raw !== "object") continue;
      if ((raw as Raw).disabled === true || (raw as Raw).enabled === false)
        continue;
      const normal = normalize(raw, harness);
      if (!normal) continue;
      const { entry, secrets } = extractSecrets(name, normal);
      const key = JSON.stringify(entry);
      const prior = found.get(name);
      if (prior) {
        if (!prior.sources.includes(harness)) prior.sources.push(harness);
        if (!prior.keys.has(key)) {
          prior.keys.add(key);
          prior.variants++;
        }
        for (const s of secrets)
          if (!prior.secrets.some((p) => p.name === s.name))
            prior.secrets.push(s);
        continue;
      }
      found.set(name, {
        name,
        entry,
        sources: [harness],
        variants: 1,
        secrets,
        keys: new Set([key]),
      });
    }
  return [...found.values()]
    .map(({ keys: _keys, ...server }) => server)
    .sort((a, b) => a.name.localeCompare(b.name));
}
