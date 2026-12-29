import { findCodex } from "./access.ts";
import { nativeAccess, nativeStatus, type NativeMethod } from "./native.ts";
import type { NativeAccess } from "./isolation.ts";
import { isolated, profileDirectory, scratch } from "./isolation.ts";
import { rmSync } from "node:fs";
import { CommandError } from "../contract.ts";
import { type Store } from "../storage/store.ts";

import type { Core } from "../runtime/core.ts";

export { findCodex, locations } from "./access.ts";

export type CodexAdapter = {
  binary: string;
  auth: "chatgpt" | "api-key" | NativeMethod;
  access?: NativeAccess;
};

const loginArgs = ["login", "-c", 'cli_auth_credentials_store="file"'];
export function factoryLogin(storeRoot: string, binary: string) {
  const cwd = scratch();
  try {
    if (!profileDirectory(storeRoot)) return "missing";
    const result = isolated(cwd, [...loginArgs, "status"], "", binary, 10000, {
      storeRoot,
    });
    const status = result.stdout + "\n" + result.stderr;
    if (result.status === 0 && /Logged in using ChatGPT/i.test(status))
      return "signed-in";
    return /Not logged in/i.test(status) ? "missing" : "unavailable";
  } catch {
    return "unavailable";
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
}

function executable(root: string, project: string) {
  const binary = findCodex(root, project);
  if (!binary)
    throw new CommandError(
      "conflict",
      "Select a trusted standalone Codex executable outside the project with SHEEP_FACTORY_CODEX.",
    );
  return binary;
}

export function requireCodex(store: Store, core: Core): CodexAdapter {
  const binary = executable(store.root, store.projectRoot);
  const access = nativeAccess("codex", store);
  if (access) {
    const auth = nativeStatus("codex", binary, access);
    if (auth) return { binary, auth, access };
    throw new CommandError(
      "conflict",
      "Check your Codex account with codex login status or run codex login.",
    );
  }
  if (core.codexCredential?.() === "configured")
    return { binary, auth: "api-key" };
  throw new CommandError(
    "conflict",
    "Run codex login in a terminal to sign in with ChatGPT. No Core CODEX_API_KEY is configured.",
  );
}
