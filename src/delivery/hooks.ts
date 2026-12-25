import { execFileSync } from "node:child_process";
import { chmodSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { hash } from "../digest.ts";
import { git, timedGit, type Edit } from "./git.ts";
import { hookProcess, scratch } from "./isolation.ts";

export const hookFormat = "cursor";
const maxFiles = 64;
const maxBytes = 1024 * 1024;
const maxSeconds = 60;

type Definition = {
  command: string;
  seconds: number;
  failClosed: boolean;
  matcher?: RegExp;
};
type HookFile = { path: string; object: string; executable: boolean };
export type HookSource = {
  definitions: Definition[];
  files: HookFile[];
  digest: string;
};
type LoadIssue = "missing" | "hook" | "event" | "timeout";
export class HookError extends Error {
  issue: LoadIssue;
  constructor(issue: LoadIssue) {
    super(issue);
    this.issue = issue;
  }
}

const object = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === "object" && !Array.isArray(value);
const only = (value: Record<string, unknown>, keys: string[]) =>
  Object.keys(value).every((key) => keys.includes(key));

function definition(value: unknown): Definition {
  if (!object(value)) throw new HookError("hook");
  if (value.type !== undefined && value.type !== "command")
    throw new HookError("event");
  const { command, timeout = 10, failClosed = false, matcher } = value;
  if (
    !only(value, ["type", "command", "timeout", "failClosed", "matcher"]) ||
    typeof command !== "string" ||
    !command.trim() ||
    command.includes("\0") ||
    typeof timeout !== "number" ||
    !(timeout > 0 && timeout <= maxSeconds) ||
    typeof failClosed !== "boolean" ||
    (matcher !== undefined && typeof matcher !== "string")
  )
    throw new HookError("hook");
  return {
    command,
    seconds: timeout,
    failClosed,
    matcher: matcher && matcher !== "*" ? new RegExp(matcher) : undefined,
  };
}

export function parseHooks(text: string) {
  const value: unknown = JSON.parse(text);
  if (
    !object(value) ||
    !only(value, ["version", "hooks"]) ||
    value.version !== 1 ||
    !object(value.hooks)
  )
    throw new HookError("hook");
  if (!only(value.hooks, ["preToolUse"])) throw new HookError("event");
  const list = value.hooks.preToolUse ?? [];
  if (!Array.isArray(list)) throw new HookError("hook");
  return list.map(definition);
}

export function loadHooks(
  root: string,
  base: string,
  directory: string,
  deadline: number,
): HookSource {
  const read = (...args: string[]) => {
    const remaining = Math.floor(deadline - performance.now());
    if (remaining <= 0) throw new HookError("timeout");
    return timedGit(root, remaining, "--no-replace-objects", ...args);
  };
  try {
    const listing = read(
      "ls-tree",
      "-rlz",
      base,
      "--",
      ":(literal)" + directory,
    );
    const entries = listing.split("\0").filter(Boolean);
    let bytes = 0;
    let config: { object: string; size: number } | undefined;
    const files = entries.map((entry) => {
      const match =
        /^100(644|755) blob ([0-9a-f]{40,64}) +([0-9]+)\t([^]+)$/.exec(entry);
      if (!match) throw new HookError("hook");
      const [, mode, id, length, path] = match as unknown as string[];
      const size = Number(length);
      bytes += size;
      if (path === directory + "/hooks.json") config = { object: id!, size };
      return { path: path!, object: id!, executable: mode === "755" };
    });
    if (!config) throw new HookError("missing");
    if (files.length > maxFiles || bytes > maxBytes || config.size > 16384)
      throw new HookError("hook");
    return {
      definitions: parseHooks(read("cat-file", "blob", config.object)),
      files,
      digest: hash(listing),
    };
  } catch (error) {
    if (
      performance.now() >= deadline ||
      (error as NodeJS.ErrnoException).code === "ETIMEDOUT"
    )
      throw new HookError("timeout");
    throw error instanceof HookError ? error : new HookError("hook");
  }
}

export function checkoutHooks(root: string, sources: HookSource[]) {
  const home = scratch();
  try {
    const project = join(home, "project");
    mkdirSync(project);
    mkdirSync(join(home, "tmp"));
    for (const file of sources.flatMap((source) => source.files)) {
      const path = join(project, file.path);
      mkdirSync(dirname(path), { recursive: true });
      const content = execFileSync(
        "/usr/bin/git",
        ["--no-replace-objects", "cat-file", "blob", file.object],
        {
          cwd: git(root, "rev-parse", "--absolute-git-dir"),
          env: { PATH: "/usr/bin:/bin" },
          timeout: 5000,
          maxBuffer: maxBytes + 1,
          stdio: ["ignore", "pipe", "pipe"],
        },
      );
      writeFileSync(path, content);
      chmodSync(path, file.executable ? 0o755 : 0o644);
    }
  } catch (error) {
    rmSync(home, { recursive: true, force: true });
    throw error;
  }
  return {
    home,
    project: join(home, "project"),
    remove: () => rmSync(home, { recursive: true, force: true }),
  };
}

export type Decision = {
  outcome: "allowed" | "denied" | "ask" | "error" | "timeout";
  message?: string;
};

function answer(stdout: string): Decision {
  if (!stdout.trim()) return { outcome: "allowed" };
  let value: unknown;
  try {
    value = JSON.parse(stdout);
  } catch {
    return { outcome: "error" };
  }
  if (!object(value)) return { outcome: "error" };
  const { permission = "allow", user_message, agent_message } = value;
  const text = user_message ?? agent_message;
  if (
    !["allow", "deny", "ask"].includes(permission as string) ||
    (text !== undefined && typeof text !== "string")
  )
    return { outcome: "error" };
  const message =
    text
      ?.replace(/[\p{Cc}\s]+/gu, " ")
      .trim()
      .slice(0, 300) || undefined;
  if (permission === "deny") return { outcome: "denied", message };
  if (permission === "ask") return { outcome: "ask", message };
  if (value.updated_input !== undefined)
    return {
      outcome: "denied",
      message: "Sheep Factory cannot apply a hook's changed input.",
    };
  return { outcome: "allowed" };
}

export function runHook(
  hook: Definition,
  place: { home: string; project: string },
  edit: Edit,
  run: { id: string; model: string; call: string },
  remaining: number,
): Decision {
  const timeout = Math.floor(Math.min(hook.seconds * 1000, remaining));
  if (timeout <= 0) return { outcome: "timeout" };
  const file_path = join(place.project, edit.path);
  const result = hookProcess(
    place.home,
    place.project,
    hook.command,
    JSON.stringify({
      conversation_id: run.id,
      generation_id: run.call,
      model: run.model,
      hook_event_name: "preToolUse",
      cursor_version: "sheep-factory",
      workspace_roots: [place.project],
      user_email: null,
      transcript_path: null,
      tool_name: toolName(edit),
      tool_input:
        edit.content === null
          ? { file_path }
          : { file_path, content: edit.content },
      tool_use_id: run.call,
      cwd: place.project,
    }),
    timeout,
  );
  if ((result.error as NodeJS.ErrnoException | undefined)?.code === "ETIMEDOUT")
    return { outcome: "timeout" };
  if (result.status === 2)
    return { ...answer(result.stdout), outcome: "denied" };
  if (result.status !== 0) return { outcome: "error" };
  if (hook.failClosed && !result.stdout.trim()) return { outcome: "error" };
  return answer(result.stdout);
}

export const toolName = (edit: Edit) =>
  edit.content === null ? "Delete" : "Write";
