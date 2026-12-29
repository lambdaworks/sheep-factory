import { statSync, accessSync, constants, realpathSync } from "node:fs";
import { homedir } from "node:os";
import { join, isAbsolute, sep } from "node:path";
import { type HarnessType } from "../factory/harness.ts";
import type { Store } from "../storage/store.ts";
import { projectRoot } from "../projects/identity.ts";
export function locations(home = homedir()) {
  return [
    join(home, ".local/bin/codex"),
    join(home, ".codex/packages/standalone/current/bin/codex"),
    "/opt/homebrew/bin/codex",
    "/usr/local/bin/codex",
  ];
}

export function findCodex(
  storeRoot: string,
  root = projectRoot(),
  override = process.env.SHEEP_FACTORY_CODEX,
  defaults = locations(),
) {
  return findExecutable(storeRoot, root, override, defaults);
}
function findExecutable(
  storeRoot: string,
  root: string,
  override: string | undefined,
  defaults: string[],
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

export function executable(
  store: Pick<Store, "root" | "projectRoot">,
  type: HarnessType,
) {
  if (type === "codex") return findCodex(store.root, store.projectRoot);
  const name = type === "claude-code" ? "claude" : type;
  return findExecutable(
    store.root,
    store.projectRoot,
    process.env["SHEEP_FACTORY_" + name.toUpperCase()] ?? "",
    [
      join(homedir(), ".local/bin", name),
      "/opt/homebrew/bin/" + name,
      "/usr/local/bin/" + name,
    ],
  );
}
export function program(type: HarnessType, binary: string) {
  return type === "pi" && /\.[cm]?js$/.test(binary)
    ? { file: realpathSync(process.execPath), args: [binary] }
    : { file: binary, args: [] as string[] };
}
