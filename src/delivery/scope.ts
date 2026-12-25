import { existsSync } from "node:fs";
import { CommandError } from "../contract.ts";
import { git, pathFor, requireState } from "./git.ts";
import type { Run } from "./records.ts";

const sensitive =
  /(^|\/)(credentials?|secrets?|auth|id_rsa|id_ed25519|tokens?|passwords?)([.\/_-]|$)/i;
const excluded =
  /(^|\/)(\.|node_modules\/|vendor\/|dist\/|build\/|coverage\/)|\.(pem|key|p12|pfx|lock|png|jpe?g|gif|woff2?|zip|pdf)$/i;

type Source = Pick<Run, "work" | "base" | "task">;

function committed({ work: root, base }: Source) {
  let tree: string;
  try {
    tree = git(root, "ls-tree", "-rlz", base);
  } catch {
    throw new CommandError("conflict", "Could not list committed files.");
  }
  const tracked = new Set<string>();
  const eligible = new Set<string>();
  for (const line of tree.split("\0")) {
    if (!line) continue;
    const file = line.slice(line.indexOf("\t") + 1);
    tracked.add(file.toLowerCase());
    const stat = /^100(?:644|755) blob \w+\s+(\d+)\t/.exec(line);
    if (
      stat &&
      Number(stat[1]) < 65536 &&
      !sensitive.test(file) &&
      !excluded.test(file) &&
      file.length <= 240
    )
      eligible.add(file);
  }
  return { tracked, eligible };
}

function mentions(text: string) {
  const paths = text.match(/[\w.@()-]+(?:\/[\w.@()-]+)+/g) ?? [];
  return new Set(paths.map((path) => path.replace(/[.)]+$/, "")));
}

function mentioned(file: string, named: Set<string>) {
  if (named.has(file)) return 2;
  const parts = file.split("/");
  while (parts.pop() && parts.length) if (named.has(parts.join("/"))) return 1;
  return 0;
}

export function inventory(run: Source, instructions = "") {
  const text = run.task.task + " " + run.task.acceptance;
  const terms = new Set(text.toLowerCase().match(/[a-z0-9]{3,}/g));
  const named = mentions(text + " " + instructions);
  const candidates = [...committed(run).eligible].map((file) => {
    const lower = file.toLowerCase();
    let score = /\.[cm]?[jt]sx?$/.test(lower) ? 1 : 0;
    for (const term of terms) if (lower.includes(term)) score += 2;
    return { file, score, mention: mentioned(file, named) };
  });
  const paths: string[] = [];
  for (const { file } of candidates.sort(
    (a, b) => b.mention - a.mention || b.score - a.score,
  )) {
    try {
      pathFor(run.work, file);
    } catch (error) {
      if (error instanceof CommandError) continue;
      throw error;
    }
    paths.push(file);
    if (paths.length === 300) break;
  }
  return paths;
}

export function validateScope(run: Source, files: string[]) {
  requireState(
    files.length > 0 && files.length <= 24,
    "Scope must select 1–24 paths.",
  );
  const { tracked, eligible } = committed(run);
  const seen = new Set<string>();
  for (const file of files) {
    const key = file.toLowerCase();
    const reject = (reason: string) =>
      "Scope can’t use " + file.slice(0, 240) + ". " + reason;
    let full: string;
    try {
      full = pathFor(run.work, file);
    } catch (error) {
      if (!(error instanceof CommandError)) throw error;
      throw new CommandError(error.code, reject(error.message));
    }
    requireState(
      file.length <= 240 && !file.startsWith("/") && !file.startsWith("./"),
      reject("Use a short path relative to the project."),
    );
    requireState(!seen.has(key), reject("It was selected twice."));
    requireState(
      !excluded.test(file) && !sensitive.test(file),
      reject("Its name or type is excluded."),
    );
    requireState(
      !tracked.has(key) || eligible.has(file),
      reject(
        "It must match a committed file’s exact name and be a regular file under 64 KB.",
      ),
    );
    requireState(
      tracked.has(key) || !existsSync(full),
      reject("It exists but isn’t a committed file."),
    );
    seen.add(key);
  }
}
