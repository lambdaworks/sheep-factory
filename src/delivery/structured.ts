import { mkdirSync, rmSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { program } from "./access.ts";
import { runtimeSettings, withAccount } from "./native.ts";
import { harnessProcess, scratch } from "./isolation.ts";
import { sessionPattern, openCodeSession, type Input } from "./protocol.ts";
import type { HarnessType } from "../factory/harness.ts";

export class HarnessFailure extends Error {}

export function parseResponse(type: HarnessType, stdout: string) {
  if (type === "claude-code") {
    const result = JSON.parse(stdout);
    if (
      result.subtype === "success" &&
      !result.is_error &&
      result.structured_output
    )
      return { id: result.session_id, payload: result.structured_output };
  } else {
    const events = stdout
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line));
    if (type === "pi") {
      const last = events.at(-1);
      const messages = events.filter(
        (e) => e.type === "message_end" && e.message?.role === "assistant",
      );
      const message = messages[0]?.message;
      if (
        events[0]?.type === "session" &&
        last?.type === "agent_settled" &&
        last.aborted === false &&
        messages.length === 1 &&
        events.filter((e) => e.type === "session").length === 1 &&
        events.filter((e) => e.type === "agent_settled").length === 1 &&
        !events.some((e) => e.type === "error") &&
        message?.stopReason === "stop"
      )
        return {
          id: events[0].id,
          payload: JSON.parse(
            message.content
              .filter((p: { type: string }) => p.type === "text")
              .map((p: { text: string }) => p.text)
              .join(""),
          ),
        };
    } else if (type === "opencode") {
      const last = events.at(-1);
      if (
        last?.type === "step_finish" &&
        last.part?.reason === "stop" &&
        events.every(
          (e) => e.type !== "error" && e.sessionID === last.sessionID,
        )
      )
        return {
          id: last.sessionID,
          payload: JSON.parse(
            events
              .filter((e) => e.type === "text")
              .map((e) => e.part.text)
              .join(""),
          ),
        };
    }
  }
  throw new HarnessFailure("invalid-response");
}

export function structured(
  input: Input,
  root: string,
  schema: unknown,
  prompt: string,
  confirm: (id: string) => void,
) {
  const { session, model, reasoning, runtime } = input;
  if (!runtime || runtime.type === "codex" || input.mcp)
    throw new HarnessFailure("invalid-adapter");
  const { type, access, binary } = runtime;
  if (!access) throw new HarnessFailure("invalid-adapter");
  const pattern = type === "opencode" ? openCodeSession : sessionPattern;
  if (
    session &&
    (!sessionPattern.test(session.key) ||
      (session.id && !pattern.test(session.id)))
  )
    throw new HarnessFailure("invalid-session");

  const home = session ? join(root, "session-" + session.key) : scratch();
  if (session && !session.id) mkdirSync(home, { mode: 0o700 });
  if (realpathSync(home) !== home) throw new HarnessFailure("invalid-session");
  const env = runtimeSettings(type, home);
  try {
    let args: string[];
    if (type === "claude-code") {
      args = [
        "--safe-mode",
        "--setting-sources",
        "",
        "-p",
        "--model",
        model,
        "--output-format",
        "json",
        "--json-schema",
        JSON.stringify(schema),
        "--tools",
        "",
        "--strict-mcp-config",
      ];
      if (reasoning) args.push("--effort", reasoning);
      if (!session) args.push("--no-session-persistence");
      else if (session.id) args.push("--resume", session.id);
    } else {
      const target = model.includes("/") ? model : "openai/" + model;
      prompt +=
        "\nReturn one JSON object without Markdown matching this JSON Schema.\n" +
        JSON.stringify(schema);
      if (type === "pi") {
        args = [
          "--mode",
          "json",
          "--model",
          target,
          "--no-tools",
          "--no-extensions",
          "--no-mcp",
          "--no-skills",
          "--no-context-files",
          "--no-prompt-templates",
          "--no-themes",
        ];
        if (session) args.push("--session-dir", join(home, "sessions"));
        else args.push("--no-session");
        if (reasoning) args.push("--thinking", reasoning);
      } else {
        args = ["run", "--pure", "--format", "json", "--model", target];
        if (reasoning) args.push("--variant", reasoning);
      }
      if (session?.id) args.push("--session", session.id);
    }
    const proc = withAccount(type, home, access, () =>
      harnessProcess(
        home,
        program(type, binary),
        args,
        prompt,
        input.seconds * 1000,
        env,
        true,
        access,
      ),
    );
    if ((proc.error as NodeJS.ErrnoException | undefined)?.code === "ETIMEDOUT")
      throw new HarnessFailure("timeout");
    if (proc.status !== 0 || proc.error)
      throw new HarnessFailure("harness-exit");
    try {
      const { id, payload } = parseResponse(type, proc.stdout);
      if (session) {
        if (
          typeof id !== "string" ||
          !pattern.test(id) ||
          (session.id && session.id !== id)
        )
          throw new HarnessFailure("invalid-session");
        confirm(id);
      }
      return payload;
    } catch (error) {
      if (error instanceof HarnessFailure) throw error;
      throw new HarnessFailure("invalid-response");
    }
  } finally {
    if (!session) rmSync(home, { recursive: true, force: true });
  }
}
