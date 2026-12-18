import { existsSync } from "node:fs";
import { CommandError } from "../contract.ts";
import { git, pathFor, requireState } from "./git.ts";
import type { Run } from "./records.ts";

const sensitive =
  /(^|\/)(credentials?|secrets?|auth|id_rsa|id_ed25519|tokens?|passwords?)([.\/_-]|$)/i;
const excluded =
  /(^|\/)(\.|node_modules\/|vendor\/|dist\/|build\/|coverage\/)|\.(pem|key|p12|pfx|lock|png|jpe?g|gif|woff2?|zip|pdf)$/i;

export function inventory({
  work: root,
  base,
  task,
}: Pick<Run, "work" | "base" | "task">) {
  let tree: string;
  try {
    tree = git(root, "ls-tree", "-rlz", base);
  } catch {
    throw new CommandError("conflict", "Could not list committed files.");
  }
  const terms = new Set(
    (task.task + " " + task.acceptance).toLowerCase().match(/[a-z0-9]{3,}/g),
  );
  const tracked = new Set<string>();
  const candidates = [];
  for (const line of tree.split("\0")) {
    if (!line) continue;
    const file = line.slice(line.indexOf("\t") + 1);
    tracked.add(file.toLowerCase());
    const stat = /^100(?:644|755) blob \w+\s+(\d+)\t/.exec(line);
    if (
      !stat ||
      Number(stat[1]) >= 65536 ||
      sensitive.test(file) ||
      excluded.test(file) ||
      file.length > 240
    )
      continue;
    const lower = file.toLowerCase();
    let score = /\.[cm]?[jt]sx?$/.test(lower) ? 1 : 0;
    for (const term of terms) if (lower.includes(term)) score += 2;
    candidates.push({ file, score });
  }
  const paths: string[] = [];
  for (const { file } of candidates.sort((a, b) => b.score - a.score)) {
    try {
      pathFor(root, file);
    } catch (error) {
      if (error instanceof CommandError) continue;
      throw error;
    }
    paths.push(file);
    if (paths.length === 300) break;
  }
  return { paths, tracked };
}

// A worker can choose existing files only from the committed inventory it saw.
// New paths must be unoccupied and pass the same exclusions.
export function validateScope(
  run: Pick<Run, "work" | "base" | "task">,
  files: string[],
) {
  requireState(
    files.length > 0 && files.length <= 24,
    "Scope must select 1–24 paths.",
  );
  const { paths, tracked } = inventory(run);
  const seen = new Set<string>();
  for (const file of files) {
    const key = file.toLowerCase();
    const full = pathFor(run.work, file);
    requireState(
      file.length <= 240 &&
        !file.startsWith("/") &&
        !file.startsWith("./") &&
        !seen.has(key) &&
        !excluded.test(file) &&
        !sensitive.test(file) &&
        (tracked.has(key) ? paths.includes(file) : !existsSync(full)),
      "Foreman selected an unavailable or unsafe path.",
    );
    seen.add(key);
  }
}
