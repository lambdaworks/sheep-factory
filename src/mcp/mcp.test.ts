import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { mcpArgs } from "../delivery/codex-json.ts";
import { outsidePath, serve } from "./broker.ts";
import { httpConnection, initialize, listTools } from "./client.ts";
import { probe } from "./connect.ts";
import {
  credentialState,
  readCredential,
  writeCredential,
} from "./credentials.ts";
import { entryProblem, serverDigest, toServer } from "./entry.ts";
import { discover, parseToml, stripJsonc } from "./harnesses.ts";
import { failureMessage } from "./launch.ts";
import {
  capturedImage,
  discardUnusedImages,
  imageCollector,
} from "./images.ts";
import { samplePng } from "../../test/support/screenshot.ts";
import { refresh, signIn } from "./oauth.ts";
import { portableEntry } from "./service.ts";

const fixture = fileURLToPath(
  new URL("../../test/support/mcp-server.mjs", import.meta.url),
);

function temp(t: { after: (f: () => void) => void }) {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "hf-mcp-")));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

const command = (tools: string[]) => ({
  command: process.execPath,
  args: [fixture],
  "x-herdr-tools": tools,
});

test("entries need a tool list and auth that names a declared secret", () => {
  assert.match(entryProblem({ command: "x" }, [])!.message, /x-herdr-tools/);
  assert.equal(entryProblem(command(["echo"]), []), undefined);
  assert.match(
    entryProblem(command(["echo", "echo"]), [])!.message,
    /each tool once/,
  );
  const url = {
    url: "https://mcp.example.com/mcp",
    "x-herdr-tools": ["echo"],
    "x-herdr-auth": { header: "Authorization", scheme: "Bearer", secret: "T" },
  };
  assert.match(entryProblem(url, [])!.message, /List T/);
  assert.equal(entryProblem(url, ["T"]), undefined);
  assert.match(
    entryProblem(
      { ...command(["echo"]), "x-herdr-auth": url["x-herdr-auth"] },
      ["T"],
    )!.message,
    /only with url/,
  );
  assert.match(
    entryProblem({ ...url, headers: { authorization: "x" } }, ["T"])!.message,
    /Remove Authorization/,
  );
  assert.match(
    entryProblem(command(["echo"]), [], "bad name")!.message,
    /letters/,
  );
  assert.match(
    entryProblem({ ...command(["echo"]), "x-herdr-other": 1 } as never, [])!
      .message,
    /unknown x-herdr-other/,
  );
});

test("digests ignore key order and change with the command or tools", () => {
  const a = serverDigest("p", { command: "a", env: { B: "1", A: "2" } });
  const b = serverDigest("p", { env: { A: "2", B: "1" }, command: "a" });
  assert.equal(a, b);
  assert.notEqual(
    a,
    serverDigest("p", { command: "b", env: { A: "2", B: "1" } }),
  );
  assert.notEqual(
    serverDigest("p", command(["echo"])),
    serverDigest("p", command(["echo", "secret"])),
  );
  const s = toServer("p", command(["echo"]), ["FIXTURE_TOKEN"]);
  assert.deepEqual(s.secrets, ["FIXTURE_TOKEN"]);
  assert.deepEqual(
    toServer("u", { url: "https://x", "x-herdr-tools": ["a"] }, ["Q"]).secrets,
    [],
  );
});

test("the path guard refuses paths outside the worktree", (t) => {
  const root = temp(t);
  mkdirSync(join(root, "design"));
  assert.equal(
    outsidePath(root, { path: join(root, "design/a.pen") }),
    undefined,
  );
  assert.equal(outsidePath(root, { path: "design/a.pen" }), undefined);
  assert.equal(outsidePath(root, { path: "/etc/passwd" }), "/etc/passwd");
  assert.equal(outsidePath(root, { path: "../x" }), "../x");
  assert.equal(outsidePath(root, { p: "~/.ssh/id" }), "~/.ssh/id");
  assert.equal(
    outsidePath(root, { nested: ["open file:///Users/x/a.pen now"] }),
    "file:///Users/x/a.pen",
  );
  assert.equal(
    outsidePath(root, { code: "x = 1/2; https://example.com/a" }),
    undefined,
  );
  assert.equal(
    outsidePath(root, {
      input: "// hero card\nconst a = 1 /2; Insert('<div></div>');",
      description: "Price is $9 /month, see /pricing and ~/notes",
    }),
    undefined,
  );
  assert.equal(
    outsidePath(root, { filePath: "/tmp/other.pen" }),
    "/tmp/other.pen",
  );
  assert.equal(
    outsidePath(root, { uri: "~/Desktop/a.pen" }),
    "~/Desktop/a.pen",
  );
  assert.equal(outsidePath(root, { documentUri: "design/a.pen" }), undefined);
  assert.equal(outsidePath(root, { url: "https://example.com/x" }), undefined);
});

test("PNG capture accepts only bounded stage-local screenshots", (t) => {
  const log = join(temp(t), "calls");
  const collect = imageCollector(log);
  const damaged = Buffer.from(samplePng, "base64");
  damaged.writeUInt32BE(99999, 16);
  const content = [
    samplePng,
    damaged.toString("base64"),
    "invalid",
    samplePng.slice(0, 60),
    samplePng,
  ].map((data) => ({ type: "image", mimeType: "image/png", data }));
  collect({ content });
  assert.match(
    JSON.stringify(content.at(-1)),
    /image-1, unavailable, unavailable, unavailable, image-2/,
  );
  assert.equal(capturedImage(log, "image-2").toString("base64"), samplePng);
  assert.throws(() => capturedImage(log, "../image-1"), /ID/);
  assert.throws(() => capturedImage(log, "image-3"), /matching/);
  discardUnusedImages(log, ["image-2"]);
  assert.throws(() => capturedImage(log, "image-1"), /matching/);
  assert.equal(capturedImage(log, "image-2").toString("base64"), samplePng);
});

test("the broker exposes allowed tools, refuses others and logs calls", async (t) => {
  const root = temp(t);
  const store = temp(t);
  const server = toServer("fix", command(["echo", "write_file", "secret"]), [
    "FIXTURE_TOKEN",
  ]);
  writeCredential(store, "proj", "fix", { secrets: { FIXTURE_TOKEN: "s3" } });
  const log = join(root, "..", "calls-" + Date.now() + ".jsonl");
  writeFileSync(log, "");
  t.after(() => rmSync(log, { force: true }));
  const broker = await serve(
    {
      storeRoot: store,
      scope: "proj",
      root,
      token: "tok",
      log,
      ready: "",
      parent: process.pid,
      servers: [server],
    },
    () => {},
  );
  t.after(broker.stop);
  const url = "http://127.0.0.1:" + broker.port + "/fix";
  const denied = await fetch(url, { method: "POST", body: "{}" });
  assert.equal(denied.status, 401);
  const c = httpConnection({ url, headers: { Authorization: "Bearer tok" } });
  await initialize(c);
  const tools = await listTools(c);
  assert.deepEqual(
    tools.map((x) => x.name),
    ["echo", "write_file", "secret"],
  );
  const call = async (name: string, args: unknown) =>
    (await c.request("tools/call", { name, arguments: args })).result as {
      isError?: boolean;
      content: { text: string }[];
    };
  assert.equal(
    (await call("echo", { text: "hi" })).content[0]!.text,
    "echo:hi",
  );
  assert.equal((await call("secret", {})).content[0]!.text, "s3");
  assert.match(
    (await call("delete_all", {})).content[0]!.text,
    /isn't allowed/,
  );
  const outside = await call("write_file", { path: "/tmp/x", text: "a" });
  assert.equal(outside.isError, true);
  await call("write_file", { path: "inside.txt", text: "a" });
  assert.equal(readFileSync(join(root, "inside.txt"), "utf8"), "a");
  const records = readFileSync(log, "utf8")
    .trim()
    .split("\n")
    .map((l) => JSON.parse(l));
  assert.deepEqual(
    records.map((r) => [r.tool, r.outcome]),
    [
      ["echo", "ok"],
      ["secret", "ok"],
      ["delete_all", "refused"],
      ["write_file", "refused"],
      ["write_file", "ok"],
    ],
  );
  assert.equal(records[3].path, "/tmp/x");
  assert.ok(!readFileSync(log, "utf8").includes("s3"));
  c.close();
});

test("the broker refuses to start when a listed tool is missing", async (t) => {
  const root = temp(t);
  await assert.rejects(
    serve(
      {
        storeRoot: temp(t),
        scope: "p",
        root,
        token: "t",
        log: join(root, "log"),
        ready: "",
        parent: process.pid,
        servers: [toServer("fix", command(["echo", "paint"]), [])],
      },
      () => {},
    ),
    /MCP server fix isn't ready on this machine: fix doesn't offer paint/,
  );
});

async function httpFixture(t: { after: (f: () => void) => void }, token = "") {
  const child = spawn(process.execPath, [fixture, "http", token], {
    stdio: ["ignore", "pipe", "inherit"],
    env: { ...process.env, FIXTURE_META: "http://127.0.0.1:1/meta" },
  });
  t.after(() => child.kill());
  const port = await new Promise<string>((r) =>
    child.stdout.once("data", (d) => r(String(d).trim())),
  );
  return "http://127.0.0.1:" + port + "/mcp";
}

test("URL servers get the stored token through x-herdr-auth", async (t) => {
  const url = await httpFixture(t, "abc");
  const store = temp(t);
  const server = toServer(
    "remote",
    {
      url,
      "x-herdr-tools": ["echo"],
      "x-herdr-auth": {
        header: "Authorization",
        scheme: "Bearer",
        secret: "R",
      },
    },
    ["R"],
  );
  const ctx = { storeRoot: store, scope: "p", cwd: store };
  assert.equal((await probe(server, ctx)).state, "token");
  writeCredential(store, "p", "remote", { secrets: { R: "wrong" } });
  assert.equal((await probe(server, ctx)).state, "token");
  writeCredential(store, "p", "remote", { secrets: { R: "abc" } });
  const ok = await probe(server, ctx);
  assert.equal(ok.state, "ready");
  assert.equal(ok.tools.length, 4);
  const plain = toServer("plain", { url, "x-herdr-tools": ["echo"] }, []);
  assert.equal((await probe(plain, ctx)).state, "signin");
});

test("command server probes report a missing program", async (t) => {
  const store = temp(t);
  const r = await probe(
    toServer(
      "gone",
      { command: "/nonexistent/mcp", "x-herdr-tools": ["a"] },
      [],
    ),
    { storeRoot: store, scope: "p", cwd: store },
  );
  assert.equal(r.state, "missing");
  assert.match(r.detail, /Couldn't start \/nonexistent\/mcp/);
});

test("credentials stay private and report what is missing", (t) => {
  const store = temp(t);
  writeCredential(store, "p", "s", { secrets: { A: "1" } });
  const dir = join(store, "mcp-credentials");
  assert.equal(statSync(dir).mode & 0o777, 0o700);
  assert.deepEqual(readCredential(store, "p", "s").secrets, { A: "1" });
  assert.deepEqual(readCredential(store, "q", "s").secrets, {});
  assert.deepEqual(
    credentialState(readCredential(store, "p", "s"), {
      secrets: ["A", "B"],
      oauth: false,
    }),
    { state: "token", missing: ["B"] },
  );
  assert.equal(
    credentialState({ secrets: {} }, { secrets: [], oauth: true }).state,
    "signin",
  );
});

test("OAuth sign-in registers, exchanges a PKCE code and refreshes", async (t) => {
  const seen: Record<string, string>[] = [];
  const auth = createServer(async (req, res) => {
    let body = "";
    for await (const c of req) body += c;
    const u = new URL(req.url!, "http://x");
    const base =
      "http://127.0.0.1:" + (auth.address() as { port: number }).port;
    const json = (v: unknown) =>
      res
        .writeHead(200, { "content-type": "application/json" })
        .end(JSON.stringify(v));
    if (u.pathname === "/.well-known/oauth-protected-resource/mcp")
      return json({ resource: base + "/mcp", authorization_servers: [base] });
    if (u.pathname === "/.well-known/oauth-authorization-server")
      return json({
        authorization_endpoint: base + "/authorize",
        token_endpoint: base + "/token",
        registration_endpoint: base + "/register",
      });
    if (u.pathname === "/register") return json({ client_id: "c1" });
    if (u.pathname === "/token") {
      const form = Object.fromEntries(new URLSearchParams(body));
      seen.push(form);
      return json({
        access_token: form.grant_type === "refresh_token" ? "a2" : "a1",
        refresh_token: "r1",
        expires_in: 3600,
      });
    }
    res.writeHead(404).end();
  });
  await new Promise<void>((r) => auth.listen(0, "127.0.0.1", r));
  t.after(() => auth.close());
  const base = "http://127.0.0.1:" + (auth.address() as { port: number }).port;
  const token = await signIn({
    serverUrl: base + "/mcp",
    open: (url) => {
      const u = new URL(url);
      assert.equal(u.searchParams.get("code_challenge_method"), "S256");
      assert.equal(u.searchParams.get("resource"), base + "/mcp");
      const back = new URL(u.searchParams.get("redirect_uri")!);
      back.searchParams.set("code", "xyz");
      back.searchParams.set("state", u.searchParams.get("state")!);
      fetch(back).catch(() => {});
    },
  });
  assert.equal(token.accessToken, "a1");
  assert.equal(seen[0]!.code, "xyz");
  assert.ok(seen[0]!.code_verifier!.length >= 43);
  const next = await refresh(token);
  assert.equal(next.accessToken, "a2");
  assert.equal(next.clientId, "c1");
});

test("Codex gets one loopback URL per server and only the listed tools", () => {
  assert.deepEqual(
    mcpArgs({
      port: 4100,
      servers: [{ name: "pencil", tools: ["open", "save"] }],
    }),
    [
      "-c",
      'approval_policy="never"',
      "-c",
      'mcp_servers.pencil.url="http://127.0.0.1:4100/pencil"',
      "-c",
      'mcp_servers.pencil.bearer_token_env_var="HERDR_MCP_TOKEN"',
      "-c",
      'mcp_servers.pencil.default_tools_approval_mode="approve"',
      "-c",
      'mcp_servers.pencil.enabled_tools=["open","save"]',
      "-c",
      "mcp_servers.pencil.startup_timeout_sec=60",
      "-c",
      "mcp_servers.pencil.tool_timeout_sec=600",
    ],
  );
});

test("start failures become a fixed message", () => {
  assert.equal(
    failureMessage("mcp-start:pencil"),
    "MCP server pencil didn't start on this machine. Check it in MCP servers and try again.",
  );
  assert.equal(failureMessage("mcp-start:a b"), undefined);
  assert.equal(failureMessage("anything else"), undefined);
});

test("harness configs are read, merged and stripped of secret values", (t) => {
  const home = temp(t);
  const repo = join(home, "repo");
  mkdirSync(join(home, ".codex"), { recursive: true });
  mkdirSync(join(home, ".config/opencode"), { recursive: true });
  mkdirSync(repo);
  writeFileSync(
    join(home, ".codex/config.toml"),
    [
      'model = "x"',
      "[mcp_servers.pencil]",
      'command = "/Applications/Pen.app/mcp"',
      'args = ["--app", "desktop"]',
      "[mcp_servers.railway]",
      'command = "railway"',
      'args = ["mcp"]',
      "[mcp_servers.railway.env]",
      'RAILWAY_TOKEN = "tok-1"',
      "[mcp_servers.linear]",
      'url = "https://mcp.linear.app/mcp"',
      'bearer_token_env_var = "LINEAR_KEY"',
      "[mcp_servers.off]",
      'command = "x"',
      "enabled = false",
    ].join("\n"),
  );
  writeFileSync(
    join(home, ".claude.json"),
    JSON.stringify({
      mcpServers: {
        pencil: {
          command: "/Applications/Pen.app/mcp",
          args: ["--app", "desktop"],
        },
      },
      projects: {
        [repo]: {
          mcpServers: {
            context7: { type: "http", url: "https://mcp.context7.com/mcp" },
          },
        },
      },
    }),
  );
  writeFileSync(
    join(home, ".config/opencode/opencode.json"),
    '{ // c\n "mcp": { "jean": { "type": "local", "command": ["jean", "mcp"], "environment": {"JEAN_HOME": "/x"} } } }',
  );
  const found = discover(home, repo);
  assert.deepEqual(
    found.map((f) => f.name),
    ["context7", "jean", "linear", "pencil", "railway"],
  );
  const pencil = found.find((f) => f.name === "pencil")!;
  assert.deepEqual(pencil.sources.sort(), ["Claude Code", "Codex"]);
  const railway = found.find((f) => f.name === "railway")!;
  assert.deepEqual(
    railway.secrets.map((s) => [s.name, s.where, s.value]),
    [["RAILWAY_TOKEN", "env", "tok-1"]],
  );
  assert.deepEqual(portableEntry(railway), {
    command: "railway",
    args: ["mcp"],
  });
  const linear = portableEntry(found.find((f) => f.name === "linear")!);
  assert.deepEqual(linear, {
    url: "https://mcp.linear.app/mcp",
    "x-herdr-auth": {
      header: "Authorization",
      scheme: "Bearer",
      secret: "LINEAR_KEY",
    },
  });
  assert.deepEqual(portableEntry(found.find((f) => f.name === "jean")!), {
    command: "jean",
    args: ["mcp"],
    env: { JEAN_HOME: "/x" },
  });
});

test("the TOML and JSONC readers handle the config subset harnesses use", () => {
  assert.deepEqual(
    parseToml('a = 1\n[t."q k"]\nb = [\'x\', "y\\n"]\nc = { d = true }\n# c\n'),
    { a: 1, t: { "q k": { b: ["x", "y\n"], c: { d: true } } } },
  );
  assert.deepEqual(JSON.parse(stripJsonc('{"a": "//x", /* c */ "b": [1,],}')), {
    a: "//x",
    b: [1],
  });
});
