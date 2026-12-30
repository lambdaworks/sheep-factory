import { existsSync, lstatSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { CommandError } from "../contract.ts";
import {
  git,
  pathFor,
  requireState,
  safeName,
  text,
  textLimit,
} from "./git.ts";

export { text, textLimit };
import type { Run } from "./records.ts";

const sensitive =
  /(^|\/)((credentials?|secrets?|tokens?|passwords?)(\.(json|ya?ml|toml|ini|env|txt|conf|cfg|properties|xml))?|auth\.json|id_(rsa|dsa|ecdsa|ed25519)(\.pub)?|\.env(\..*)?|\.netrc|\.npmrc|\.pypirc)$|(^|\/)(secrets|credentials)\//i;
const excluded =
  /(^|\/)(\.|node_modules\/|vendor\/|dist\/|build\/|coverage\/)|\.(pem|key|p12|pfx|keystore|jks|lock)$/i;
const guide =
  /^(?:\.(?:claude|agents|github|cursor)\/[^\0]*\.(?:md|mdc|txt)|(?:[^\0]*\/)?(?:AGENTS|CLAUDE|GEMINI)\.md)$/;
const instruction = /(^|\/)(AGENTS|CLAUDE)\.md$/;
const referenceLimit = 128 * 1024;
const referenceBudget = 384 * 1024;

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
  const guides = new Set<string>();
  const files = new Set<string>();
  for (const line of tree.split("\0")) {
    if (!line) continue;
    const file = line.slice(line.indexOf("\t") + 1);
    tracked.add(file.toLowerCase());
    files.add(file);
    const stat = /^100(?:644|755) blob \w+\s+(\d+)\t/.exec(line);
    if (!stat || sensitive.test(file) || file.length > 240) continue;
    if (!excluded.test(file)) eligible.add(file);
    if (guide.test(file) && Number(stat[1]) <= referenceLimit) guides.add(file);
  }
  return { tracked, eligible, guides, files };
}

function mentions(text: string) {
  const paths =
    text.match(
      /[\p{L}\p{N}_.@()&+,'!#=~%-]+(?:\/[\p{L}\p{N}_.@()&+,'!#=~%-]+)+/gu,
    ) ?? [];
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
  const { eligible, guides } = committed(run);
  const candidates = [...new Set([...eligible, ...guides])].map((file) => {
    const lower = file.toLowerCase();
    let score = guides.has(file) ? 1 : 0;
    for (const term of terms) if (lower.includes(term)) score += 2;
    return { file, score, mention: mentioned(file, named) };
  });
  const paths: string[] = [];
  for (const { file } of candidates.sort(
    (a, b) => b.mention - a.mention || b.score - a.score,
  )) {
    try {
      if (guides.has(file)) referencePath(run.work, file);
      else pathFor(run.work, file);
    } catch (error) {
      if (error instanceof CommandError) continue;
      throw error;
    }
    paths.push(file);
    if (paths.length === 1000) break;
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
      reject("It must match a committed regular file’s exact name."),
    );
    requireState(
      tracked.has(key) || !existsSync(full),
      reject("It exists but isn’t a committed file."),
    );
    seen.add(key);
  }
}

export function requestedPaths(run: Source, files: string[], feedback: string) {
  const { eligible } = committed(run);
  const out = [...files];
  const words =
    feedback
      .replace(/[a-z][a-z0-9+.-]*:\/\/\S+/gi, " ")
      .match(/[\p{L}\p{N}_.@()&+,'!#=~%/-]+/gu) ?? [];
  for (const word of words) {
    const file = word.replace(/^[('!,]+|[.,)'!]+$/g, "").replace(/^\.\//, "");
    if (
      out.length === 24 ||
      out.some((path) => path.toLowerCase() === file.toLowerCase()) ||
      (!eligible.has(file) && !/[^/]\.[a-z][a-z0-9]+$/i.test(file))
    )
      continue;
    try {
      validateScope(run, [file]);
    } catch (error) {
      if (error instanceof CommandError) continue;
      throw error;
    }
    out.push(file);
  }
  return out;
}

function referencePath(work: string, file: string) {
  const parts = file.split("/");
  requireState(
    file.length <= 240 &&
      !sensitive.test(file) &&
      parts[0] !== ".git" &&
      parts.every(
        (part) => part && part !== "." && part !== ".." && safeName.test(part),
      ),
    "Choose a committed instruction or reference file.",
  );
  let current = work;
  for (const part of parts) {
    current = join(current, part);
    const stat = lstatSync(current, { throwIfNoEntry: false });
    requireState(
      !!stat && (stat.isDirectory() || (stat.isFile() && stat.nlink === 1)),
      "Refusing a missing, linked or special reference file.",
    );
  }
  return current;
}

export function validateReferences(run: Source, references: string[]) {
  requireState(references.length <= 24, "Choose at most 24 reference files.");
  const { files } = committed(run);
  for (const file of references) {
    const reject = (reason: string) =>
      "Scope can’t read " + file.slice(0, 240) + ". " + reason;
    requireState(files.has(file), reject("It must be a committed file."));
    try {
      referencePath(run.work, file);
    } catch (error) {
      if (!(error instanceof CommandError)) throw error;
      throw new CommandError(error.code, reject(error.message));
    }
  }
}

export function references(
  run: Source & { scope?: { files: string[]; references?: string[] } },
) {
  const scoped = run.scope?.files ?? [];
  const wanted = new Set(run.scope?.references ?? []);
  for (const file of committed(run).files) {
    if (!instruction.test(file)) continue;
    const dir = file.includes("/") ? file.slice(0, file.lastIndexOf("/")) : "";
    if (!dir || scoped.some((p) => p.startsWith(dir + "/"))) wanted.add(file);
  }
  const out: Record<string, string> = {};
  const skipped: string[] = [];
  let total = 0;
  for (const file of [...wanted].filter((f) => !scoped.includes(f)).sort()) {
    let full: string;
    try {
      full = referencePath(run.work, file);
    } catch (error) {
      if (error instanceof CommandError) {
        skipped.push(file);
        continue;
      }
      throw error;
    }
    const size = lstatSync(full).size;
    if (size > referenceLimit || total + size > referenceBudget) {
      skipped.push(file);
      continue;
    }
    const bytes = readFileSync(full);
    if (!text(bytes)) {
      skipped.push(file);
      continue;
    }
    total += size;
    out[file] = bytes.toString();
  }
  return { references: out, skipped };
}
