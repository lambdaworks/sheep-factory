import {
  lstatSync,
  mkdirSync,
  realpathSync,
  rmSync,
  symlinkSync,
} from "node:fs";
import { homedir } from "node:os";
import { join, dirname, isAbsolute, sep } from "node:path";
import type { HarnessType } from "../factory/harness.ts";
import type { Store } from "../storage/store.ts";
import { program } from "./access.ts";
import { harnessProcess, scratch, type NativeAccess } from "./isolation.ts";
import { requireState } from "./git.ts";

export type NativeMethod = "subscription" | "native-key";
export type Location = Pick<Store, "root" | "projectRoot">;
const paths = {
  codex: [".codex", "auth.json"],
  "claude-code": [".claude", ".credentials.json"],
  pi: [".pi/agent", "auth.json"],
  opencode: [".local/share/opencode", "auth.json"],
} as const;

function credentialPath(type: HarnessType) {
  const [directory, name] = paths[type];
  const configured = {
    codex: process.env.CODEX_HOME,
    "claude-code": process.env.CLAUDE_CONFIG_DIR,
    pi: process.env.PI_CODING_AGENT_DIR,
    opencode:
      process.env.XDG_DATA_HOME && join(process.env.XDG_DATA_HOME, "opencode"),
  };
  const parent = configured[type] || join(homedir(), directory);
  requireState(isAbsolute(parent), "Use an absolute harness home.");
  return join(parent, name);
}

function verify(file: string) {
  const st = lstatSync(file);
  requireState(
    st.isFile() &&
      st.uid === process.getuid?.() &&
      st.nlink === 1 &&
      realpathSync(file) === file,
    "Check the native harness credential file.",
  );
}

export function nativeAccess(
  type: HarnessType,
  store: Location,
): NativeAccess | undefined {
  const file = credentialPath(type);
  if (!lstatSync(file, { throwIfNoEntry: false }))
    return type === "claude-code" && !process.env.CLAUDE_CONFIG_DIR
      ? { keychain: true }
      : undefined;
  verify(file);
  requireState(
    ![store.root, store.projectRoot].some((dir) => file.startsWith(dir + sep)),
    "Keep harness credentials outside the checkout and Factory state.",
  );
  return { file };
}

export function withAccount<T>(
  type: HarnessType,
  home: string,
  access: NativeAccess,
  run: () => T,
): T {
  if (!access.file) {
    requireState(
      type === "claude-code" && access.keychain,
      "Missing harness sign-in.",
    );
    return run();
  }
  verify(access.file);
  const [directory, name] = paths[type];
  const alias = join(home, type === "codex" ? "" : directory, name);
  mkdirSync(dirname(alias), { recursive: true, mode: 0o700 });
  requireState(
    realpathSync(dirname(alias)) === dirname(alias),
    "Invalid worker home.",
  );
  symlinkSync(access.file, alias);
  try {
    return run();
  } finally {
    rmSync(alias, { force: true });
  }
}

export function runtimeSettings(
  type: HarnessType,
  home: string,
): Record<string, string> {
  switch (type) {
    case "codex":
      return { CODEX_HOME: home };
    case "claude-code":
      return {
        CLAUDE_CODE_TMPDIR: home,
        ENABLE_TOOL_SEARCH: "false",
        CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1",
      };
    case "pi":
      return { PI_CODING_AGENT_DIR: join(home, paths.pi[0]), PI_OFFLINE: "1" };
    case "opencode":
      return {
        OPENCODE_DISABLE_MODELS_FETCH: "1",
        OPENCODE_DISABLE_AUTOUPDATE: "1",
        OPENCODE_DISABLE_DEFAULT_PLUGINS: "1",
        OPENCODE_CONFIG_CONTENT: JSON.stringify({
          agent: { title: { disable: true }, summary: { disable: true } },
          permission: { "*": "deny" },
          enabled_providers: ["openai"],
        }),
      };
  }
}
const statusArgs = {
  codex: ["login", "status"],
  "claude-code": ["auth", "status", "--json"],
  pi: ["auth", "check", "--provider", "openai", "--no-refresh", "--json"],
  opencode: ["auth", "list", "--pure"],
};
export function methodFromStatus(
  type: HarnessType,
  output: string,
): NativeMethod | undefined {
  switch (type) {
    case "codex":
      if (/Logged in using ChatGPT/i.test(output)) return "subscription";
      if (/API key configured|Logged in using an API key/i.test(output))
        return "native-key";
      break;
    case "claude-code": {
      const data = JSON.parse(output);
      if (data.loggedIn && data.authMethod === "claude.ai")
        return "subscription";
      break;
    }
    case "pi": {
      const data = JSON.parse(output);
      if (data.status === "ready" && data.provider === "openai") {
        if (data.authType === "oauth") return "subscription";
        if (data.authType === "api_key") return "native-key";
      }
      break;
    }
    case "opencode": {
      const entry = output
        .replace(/\x1b\[[0-9;]*m/g, "")
        .match(/^\s*[●•]?\s*OpenAI\s+(oauth|api)\s*$/im);
      if (entry)
        return entry[1]?.toLowerCase() === "oauth"
          ? "subscription"
          : "native-key";
      break;
    }
  }
}
export function nativeStatus(
  type: HarnessType,
  binary: string,
  access: NativeAccess,
) {
  const home = scratch();
  try {
    const result = withAccount(type, home, access, () =>
      harnessProcess(
        home,
        program(type, binary),
        statusArgs[type],
        "",
        6000,
        runtimeSettings(type, home),
        false,
        access,
      ),
    );
    if (result.status !== 0) return;
    return methodFromStatus(
      type,
      type === "codex" ? result.stdout + "\n" + result.stderr : result.stdout,
    );
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
}
