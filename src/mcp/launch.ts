import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { BrokerConfig } from "./broker.ts";
import type { McpServer } from "./entry.ts";

export type StageMcp = { root: string; scope: string; servers: McpServer[] };

export const brokerLog = "mcp-calls.jsonl";

export class McpStartFailure extends Error {}

export function failureCode(server?: string) {
  return "mcp-start:" + (server ?? "");
}

export function failureMessage(reason: string) {
  const m = /^mcp-start:([A-Za-z0-9_-]{0,64})$/.exec(reason);
  if (!m) return undefined;
  return (
    "MCP server " +
    (m[1] || "") +
    " didn't start on this machine. Check it in MCP servers and try again."
  ).replace("server  didn't", "servers didn't");
}

const pause = (ms: number) =>
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

export function startBroker(
  storeRoot: string,
  stageDir: string,
  mcp: StageMcp,
  timeoutMs = 360000,
) {
  const token = randomBytes(24).toString("hex");
  const configPath = join(stageDir, "mcp-config.json");
  const ready = join(stageDir, "mcp-ready.json");
  const config: BrokerConfig = {
    storeRoot,
    scope: mcp.scope,
    root: mcp.root,
    token,
    log: join(stageDir, brokerLog),
    ready,
    parent: process.pid,
    servers: mcp.servers,
  };
  writeFileSync(config.log, "", { mode: 0o600, flag: "a" });
  writeFileSync(configPath, JSON.stringify(config), {
    mode: 0o600,
    flag: "wx",
  });
  const child = spawn(
    process.execPath,
    [fileURLToPath(new URL("./broker.ts", import.meta.url)), configPath],
    { cwd: mcp.root, stdio: "ignore" },
  );
  const stop = () => {
    if (child.exitCode === null) child.kill("SIGTERM");
    rmSync(configPath, { force: true });
    rmSync(ready, { force: true });
  };
  const deadline = Date.now() + timeoutMs;
  while (!existsSync(ready)) {
    if (child.exitCode !== null || Date.now() > deadline) {
      stop();
      throw new McpStartFailure(failureCode());
    }
    pause(100);
  }
  pause(20);
  const state = JSON.parse(readFileSync(ready, "utf8")) as {
    port?: number;
    error?: string;
  };
  if (!state.port) {
    stop();
    const name = /^MCP server ([A-Za-z0-9_-]{1,64}) /.exec(
      state.error ?? "",
    )?.[1];
    if (state.error) console.error(state.error);
    throw new McpStartFailure(failureCode(name));
  }
  return { port: state.port, token, stop };
}

export function instructions(mcp: StageMcp, build: boolean) {
  const names = mcp.servers.map((s) => s.name).join(", ");
  return (
    "\nMCP servers available: " +
    names +
    ". They act on this run's worktree at " +
    mcp.root +
    ". Name only files inside it. For a PNG screenshot artifact use type png and the exact image-N source ID appended to that tool response. Never send image bytes or paths." +
    (build
      ? " Files they change in that worktree are part of the change when their paths are in context.files. Don't repeat those files in edits."
      : " No files persist from this stage. Only the build stage keeps file changes.")
  );
}
