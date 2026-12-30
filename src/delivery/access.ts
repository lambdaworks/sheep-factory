import {
  statSync,
  accessSync,
  constants,
  readdirSync,
  realpathSync,
} from "node:fs";
import { homedir } from "node:os";
import { dirname, join, isAbsolute, sep } from "node:path";
import { type HarnessType } from "../factory/harness.ts";
import type { Store } from "../storage/store.ts";
import { projectRoot } from "../projects/identity.ts";

function managed(home: string) {
  const nvm = join(home, ".nvm/versions/node");
  const fnm = join(home, ".local/share/fnm/node-versions");
  return [
    [nvm, "bin/codex"],
    [fnm, "installation/bin/codex"],
  ].flatMap(([directory, path]) => {
    try {
      return readdirSync(directory!)
        .sort((a, b) => b.localeCompare(a, "en", { numeric: true }))
        .map((version) => join(directory!, version, path!));
    } catch {
      return [];
    }
  });
}

function packaged(binary: string) {
  const suffix = join("@openai", "codex", "bin", "codex.js");
  if (!binary.endsWith(sep + suffix)) return binary;
  const root = dirname(dirname(binary));
  const name = "codex-" + process.platform + "-" + process.arch;
  const target =
    (process.arch === "arm64" ? "aarch64" : "x86_64") +
    (process.platform === "darwin" ? "-apple-darwin" : "-unknown-linux-musl");
  const file = join("vendor", target, "bin", "codex");
  for (const directory of [
    join(root, "node_modules", "@openai", name),
    join(dirname(root), name),
    root,
  ])
    try {
      return realpathSync(join(directory, file));
    } catch {
      continue;
    }
  throw Error("Missing Codex platform package.");
}

export function locations(home = homedir()) {
  return [
    join(home, ".local/bin/codex"),
    join(home, ".codex/packages/standalone/current/bin/codex"),
    "/opt/homebrew/bin/codex",
    "/usr/local/bin/codex",
    ...managed(home),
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
      const binary = packaged(realpathSync(path));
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
