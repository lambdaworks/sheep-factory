import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { isolated, profileDirectory, scratch } from "./isolation.ts";
import {
  accessSync,
  constants,
  realpathSync,
  statSync,
  mkdirSync,
  rmSync,
} from "node:fs";
import { homedir } from "node:os";
import { isAbsolute, join, sep } from "node:path";
import { CommandError } from "../contract.ts";
import { type Store } from "../storage/store.ts";
import { projectRoot } from "../projects/identity.ts";
import type { Core } from "../runtime/core.ts";

export function locations(home = homedir()) {
  return [
    join(home, ".local/bin/codex"),
    join(home, ".codex/packages/standalone/current/bin/codex"),
    "/opt/homebrew/bin/codex",
    "/usr/local/bin/codex",
  ];
}

// Desktop can have a minimal PATH. Never search project-controlled PATH entries
// or fall back to another installation when the owner specified a binary.
export function findCodex(
  storeRoot: string,
  root = projectRoot(),
  override = process.env.SHEEP_FACTORY_CODEX,
  defaults = locations(),
) {
  for (const path of override ? [override] : defaults) {
    if (!isAbsolute(path)) continue;
    try {
      const binary = realpathSync(path);
      if (
        [root, storeRoot].some(
          (dir) => binary.startsWith(dir + sep) || path.startsWith(dir + sep),
        )
      )
        continue;
      if (!statSync(binary).isFile()) continue;
      accessSync(binary, constants.X_OK);
      return binary;
    } catch {
      continue;
    }
  }
  return undefined;
}

export type CodexAdapter = { binary: string; auth: "chatgpt" | "api-key" };

const loginArgs = ["login", "-c", 'cli_auth_credentials_store="file"'];
const setup =
  "Run node " +
  JSON.stringify(fileURLToPath(new URL("../cli.ts", import.meta.url))) +
  " delivery login in a local terminal, then review the run again.";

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

export function login(home: string) {
  mkdirSync(home, { mode: 0o700, recursive: true });
  const storeRoot = realpathSync(home);
  const project = projectRoot();
  const binary = executable(storeRoot, project);
  if (storeRoot === project || storeRoot.startsWith(project + sep))
    throw new CommandError(
      "conflict",
      "Keep factory state outside the checkout.",
    );
  if (!profileDirectory(storeRoot))
    mkdirSync(join(storeRoot, "codex-login"), { mode: 0o700 });
  const profile = profileDirectory(storeRoot)!;
  if (factoryLogin(storeRoot, binary) !== "signed-in") {
    const result = spawnSync(binary, [...loginArgs, "--device-auth"], {
      cwd: profile,
      stdio: "inherit",
      env: {
        HOME: profile,
        CODEX_HOME: profile,
        PATH: "/usr/bin:/bin",
        LANG: "en_US.UTF-8",
      },
    });
    if (result.status !== 0 || factoryLogin(storeRoot, binary) !== "signed-in")
      throw new CommandError(
        "conflict",
        "Factory sign-in was not confirmed. Complete the Codex device login in this terminal and try again.",
      );
  }
  return { factoryLogin: "signed-in" };
}

export function requireCodex(store: Store, core: Core): CodexAdapter {
  const binary = executable(store.root, store.projectRoot);
  const credential = core.codexCredential?.();
  if (credential === "configured") return { binary, auth: "api-key" };
  const profile = factoryLogin(store.root, binary);
  if (profile === "signed-in") return { binary, auth: "chatgpt" };
  if (profile === "unavailable")
    throw new CommandError(
      "conflict",
      "Cannot verify the private Factory login. Check delivery probe and profile permissions.",
    );
  if (credential === "missing")
    throw new CommandError(
      "conflict",
      "Codex needs a Factory sign-in or a Core CODEX_API_KEY. " + setup,
    );
  throw new CommandError(
    "conflict",
    "Could not check Herdr Core credentials. Check the Core connection or sign in separately. " +
      setup,
  );
}
