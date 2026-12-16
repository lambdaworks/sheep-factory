import { readFileSync, writeFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { isolated, scratch } from "./isolation.ts";
import type { Input } from "./protocol.ts";
export class CodexFailure extends Error {}
const errors: [RegExp, string][] = [
  [
    /unsupported model|model.{0,70}(not supported|not available|does not exist|not found)|model_not_found/i,
    "Choose an available Codex model.",
  ],
  [/invalid.*schema|schema.*invalid/i, "Codex rejected the stage schema."],
  [
    /401|unauthorized|sign in|authentication failed/i,
    "Check the Factory sign-in.",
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
    reason === "timeout" ||
    reason === "Codex did not complete." ||
    errors.some(([, message]) => reason === message)
  );
}
export function codexJson(
  input: Pick<Input, "model" | "reasoning" | "binary" | "seconds" | "auth">,
  storeRoot: string,
  schema: unknown,
  prompt: string,
): unknown {
  if (!input.binary) throw Error("Missing Codex adapter");
  const cwd = scratch();
  try {
    writeFileSync(join(cwd, "schema.json"), JSON.stringify(schema));
    const args = [
      "exec",
      "--ephemeral",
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
    const proc = isolated(
      cwd,
      [...args, "-"],
      prompt,
      input.binary,
      input.seconds * 1000,
      input.auth === "chatgpt" ? { storeRoot } : process.env.CODEX_API_KEY,
    );
    if ((proc.error as NodeJS.ErrnoException | undefined)?.code === "ETIMEDOUT")
      throw new CodexFailure("timeout");
    if (proc.error || proc.status !== 0)
      throw new CodexFailure(
        errors.find(([pattern]) => pattern.test(proc.stderr || ""))?.[1] ??
          "Codex did not complete.",
      );
    return JSON.parse(readFileSync(join(cwd, "answer.json"), "utf8"));
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
}
