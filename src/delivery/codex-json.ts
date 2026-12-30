import { mkdirSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { isolated, type McpAccess, scratch } from "./isolation.ts";
import { withAccount } from "./native.ts";
import { sessionPattern, type Input } from "./protocol.ts";
import { readObject } from "../storage/artifacts.ts";
import { pngSize } from "../mcp/images.ts";
export class CodexFailure extends Error {}
export type Usage = { input: number; cached: number; output: number };
export function readUsage(stdout: string): Usage | null {
  try {
    const events = stdout
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line));
    const turns = events.filter((e) => e?.type === "turn.completed");
    const usage = turns[0]?.usage;
    const [input, cached, output] = [
      usage?.input_tokens,
      usage?.cached_input_tokens ?? 0,
      usage?.output_tokens,
    ];
    return turns.length === 1 &&
      !events.some((e) => e?.type === "turn.failed") &&
      [input, cached, output].every((n) => Number.isSafeInteger(n) && n >= 0) &&
      cached <= input &&
      input + output > 0
      ? { input, cached, output }
      : null;
  } catch {
    return null;
  }
}
const sessionError = "Codex did not confirm the expected session.";
const errors: [RegExp, string][] = [
  [
    /unsupported model|model.{0,70}(not supported|not available|does not exist|not found)|model_not_found/i,
    "Choose an available Codex model.",
  ],
  [/invalid.*schema|schema.*invalid/i, "Codex rejected the stage schema."],
  [
    /401|unauthorized|sign in|authentication failed/i,
    "Check your account with codex login status.",
  ],
  [/rate limit|usage limit|429|quota/i, "Codex usage limit reached."],
  [
    /certificate|certverify|invalid peer/i,
    "Codex could not validate the provider certificate.",
  ],
  [
    /name resolution|dns error|failed to lookup/i,
    "Codex could not resolve the provider hostname.",
  ],
  [
    /operation not permitted|permission denied/i,
    "Codex reported a permission error.",
  ],
  [
    /unexpected status 400|bad request/i,
    "The provider rejected the request format.",
  ],
  [/403 Forbidden/i, "The provider denied access."],
  [
    /handshake|dns|failed to connect|connection|network|sending request|stream disconnected/i,
    "Codex could not connect to the provider.",
  ],

  [
    /unexpected argument|unrecognized|unknown flag/i,
    "Check the installed Codex CLI options.",
  ],
];
export function safeFailure(reason: string) {
  return (
    reason === sessionError ||
    reason === "timeout" ||
    reason === "Codex did not complete." ||
    errors.some(([, message]) => reason === message)
  );
}
export function codexJson(
  input: Pick<
    Input,
    | "model"
    | "reasoning"
    | "binary"
    | "seconds"
    | "auth"
    | "session"
    | "runtime"
    | "images"
  >,
  storeRoot: string,
  schema: unknown,
  prompt: string,
  confirm?: (id: string) => void,
  measure?: (usage: Usage | null) => void,
  mcp?: McpAccess & { servers: { name: string; tools: string[] }[] },
): unknown {
  const { binary, auth } = input.runtime ?? input;
  if (!binary) throw Error("Missing Codex adapter");
  const cwd = scratch();
  try {
    writeFileSync(join(cwd, "schema.json"), JSON.stringify(schema));
    const { session } = input;
    if (
      session &&
      (!sessionPattern.test(session.key) ||
        (session.id && !sessionPattern.test(session.id)))
    )
      throw new CodexFailure(sessionError);
    const home =
      session && auth !== "chatgpt"
        ? join(storeRoot, "session-" + session.key)
        : undefined;
    if (home && !session?.id) mkdirSync(home, { mode: 0o700 });
    const args = [
      "exec",
      ...(session ? [] : ["--ephemeral"]),
      ...(session || measure ? ["--json"] : []),
      "--ignore-user-config",
      "--skip-git-repo-check",
      "--disable",
      "shell_tool",
      "--disable",
      "apps",
      "--sandbox",
      "read-only",
      "--output-schema",
      "schema.json",
      "-o",
      "answer.json",
    ];
    if (input.model) args.push("--model", input.model);
    if (input.reasoning)
      args.push(
        "-c",
        "model_reasoning_effort=" + JSON.stringify(input.reasoning),
      );
    if (mcp) args.push(...mcpArgs(mcp));
    if (session?.id) args.push("resume", session.id);
    for (const [index, digest] of (input.images ?? []).entries()) {
      const png = readObject(storeRoot, digest);
      pngSize(png);
      const path = join(cwd, "attachment-" + (index + 1) + ".png");
      writeFileSync(path, png, { mode: 0o600, flag: "wx" });
      args.push("--image", path);
    }
    const access = input.runtime?.access;
    if ((auth === "subscription" || auth === "native-key") && !access)
      throw new CodexFailure("Missing Codex account");
    const invoke = () =>
      isolated(
        cwd,
        [...args, "-"],
        prompt,
        binary,
        input.seconds * 1000,
        access
          ? { native: access }
          : auth === "chatgpt"
            ? { storeRoot }
            : process.env.CODEX_API_KEY,
        home,
        mcp && { port: mcp.port, token: mcp.token },
      );
    const proc = access
      ? withAccount("codex", home ?? cwd, access, invoke)
      : invoke();
    if ((proc.error as NodeJS.ErrnoException | undefined)?.code === "ETIMEDOUT")
      throw new CodexFailure("timeout");
    if (proc.error || proc.status !== 0)
      throw new CodexFailure(
        errors.find(([pattern]) => pattern.test(proc.stderr || ""))?.[1] ??
          "Codex did not complete.",
      );
    measure?.(readUsage(proc.stdout));
    if (session) {
      const threads = proc.stdout
        .trim()
        .split("\n")
        .map((line) => JSON.parse(line))
        .filter((entry) => entry.type === "thread.started");
      const id = threads[0]?.thread_id;
      if (
        threads.length !== 1 ||
        typeof id !== "string" ||
        !sessionPattern.test(id) ||
        (session.id && session.id !== id) ||
        !confirm
      )
        throw new CodexFailure(sessionError);
      confirm(id);
    }
    return JSON.parse(readFileSync(join(cwd, "answer.json"), "utf8"));
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
}

export function mcpArgs(mcp: {
  port: number;
  servers: { name: string; tools: string[] }[];
}) {
  const args = ["-c", 'approval_policy="never"'];
  for (const s of mcp.servers) {
    const key = "mcp_servers." + s.name + ".";
    args.push(
      "-c",
      key +
        "url=" +
        JSON.stringify("http://127.0.0.1:" + mcp.port + "/" + s.name),
      "-c",
      key + 'bearer_token_env_var="HERDR_MCP_TOKEN"',
      "-c",
      key + 'default_tools_approval_mode="approve"',
      "-c",
      key + "enabled_tools=" + JSON.stringify(s.tools),
      "-c",
      key + "startup_timeout_sec=60",
      "-c",
      key + "tool_timeout_sec=600",
    );
  }
  return args;
}
