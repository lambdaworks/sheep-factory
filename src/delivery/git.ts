import { execFileSync } from "node:child_process";
import {
  chmodSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { CommandError } from "../contract.ts";
import { hash } from "../digest.ts";
import { canonical } from "../factory/profile.ts";

export function requireState(ok: unknown, message: string): asserts ok {
  if (!ok) throw new CommandError("conflict", message);
}

export function git(root: string, ...args: string[]) {
  return timedGit(root, 30000, ...args);
}

export function timedGit(root: string, timeout: number, ...args: string[]) {
  const env = Object.fromEntries(
    Object.entries(process.env).filter(([key]) => !key.startsWith("GIT_")),
  );
  return execFileSync(
    "/usr/bin/git",
    [
      "-c",
      "core.hooksPath=/dev/null",
      "-c",
      "core.fsmonitor=false",
      "-c",
      "maintenance.auto=false",
      "-c",
      "user.name=Sheep Factory",
      "-c",
      "user.email=herdr@localhost",
      "-c",
      "commit.gpgSign=false",
      ...args,
    ],
    {
      cwd: root,
      encoding: "utf8",
      timeout,
      stdio: ["ignore", "pipe", "pipe"],
      env,
      maxBuffer: 256 * 1024 * 1024,
    },
  ).trimEnd();
}

export function pathFor(root: string, path: string) {
  const local = path.startsWith(root + "/")
    ? path.slice(root.length + 1)
    : path;
  requireState(!local.startsWith("/"), "Choose a file inside this project.");
  requireState(
    !/[*?]/.test(local),
    "Replace the wildcard with an exact file name such as test/retry.test.mjs.",
  );
  const parts = local.replace(/^(?:\.\/)+/, "").split("/");
  let current = root;
  for (const [index, part] of parts.entries()) {
    requireState(
      part && part !== ".",
      "Enter a file path such as src/save.mjs.",
    );
    requireState(part !== "..", "Use a project-relative path without '..'.");
    requireState(
      !part.startsWith("."),
      "Hidden files and directories are excluded.",
    );
    requireState(
      safeName.test(part) && part === part.trim(),
      "Use letters, numbers, internal spaces or . _ - @ ( ) & + , ' ! # = ~ % in file names.",
    );
    current = join(current, part);
    const stat = lstatSync(current, { throwIfNoEntry: false });
    if (!stat) continue;
    requireState(
      stat.isDirectory() || (stat.isFile() && stat.nlink === 1),
      "Refusing a linked or special file.",
    );
    if (index === parts.length - 1)
      requireState(
        stat.isFile(),
        "Choose a specific file inside the directory.",
      );
    else
      requireState(
        stat.isDirectory(),
        "A parent component is not a directory.",
      );
  }
  return current;
}

export const safeName = /^[\p{L}\p{M}\p{N}_. @()&+,'!#=~%\u2013\u2014-]+$/u;

export function text(bytes: Buffer) {
  return !bytes.includes(0) && Buffer.from(bytes.toString()).equals(bytes);
}

export const textLimit = 256 * 1024;

export function readable(diff: string) {
  return diff
    .split(/(?=^diff --git )/m)
    .map((part) => {
      const at = /^diff --git a\/.+\.pen b\/.+\.pen\n/i.test(part)
        ? part.search(/\n(?:GIT binary patch\n|--- )/)
        : part.indexOf("\nGIT binary patch\n");
      if (at < 0) return part;
      return part.slice(0, at) + "\nBinary file changed. Content not shown.\n";
    })
    .join("");
}

export const systemFile = /^(\.DS_Store|\._.*|Thumbs\.db|desktop\.ini)$/i;

export function tidy(work: string) {
  git(work, "clean", "-qfdX");
  for (const path of git(
    work,
    "ls-files",
    "--others",
    "--exclude-standard",
    "-z",
  )
    .split("\0")
    .filter(Boolean))
    if (systemFile.test(path.split("/").pop()!)) unlinkSync(join(work, path));
}

export type Edit = {
  path: string;
  content: string | null;
  executable: boolean;
};
export function apply(root: string, edits: Edit[], allow: string[]) {
  requireState(
    new Set(edits.map((e) => e.path.toLowerCase())).size === edits.length,
    "Duplicate edit.",
  );
  for (const e of edits) {
    requireState(
      allow.includes(e.path),
      "Edit outside the work scope: " + e.path.slice(0, 240) + ".",
    );
    const path = pathFor(root, e.path);
    if (e.content !== null && existsSync(path))
      requireState(
        statSync(path).size <= textLimit && text(readFileSync(path)),
        "Change " +
          e.path +
          " through its MCP server. It's binary or too large to edit as text.",
      );
    if (e.content === null) {
      if (existsSync(path)) unlinkSync(path);
    } else {
      mkdirSync(dirname(path), { recursive: true });
      writeFileSync(path, e.content);
      chmodSync(path, e.executable ? 0o755 : 0o644);
    }
  }
}

export function restoreWork(work: string, head: string) {
  git(work, "reset", "-q", "--hard", head);
  git(work, "clean", "-qfdx");
}

export function changedPaths(work: string, head: string) {
  tidy(work);
  git(work, "add", "-f", "-A", "--", ".");
  const changed = git(
    work,
    "diff",
    "--cached",
    "--no-renames",
    "--name-only",
    "-z",
    head,
  )
    .split("\0")
    .filter(Boolean);
  git(work, "reset", "-q");
  return changed;
}

export function onlyEdits(work: string, head: string, edits: Edit[]) {
  tidy(work);
  git(work, "add", "-f", "-A", "--", ".");
  const changed = git(
    work,
    "diff",
    "--cached",
    "--no-renames",
    "--name-only",
    "-z",
    head,
  )
    .split("\0")
    .filter(Boolean);
  git(work, "reset", "-q");
  const byPath = new Map(edits.map((e) => [e.path, e]));
  return changed.every((path) => {
    const e = byPath.get(path);
    if (!e) return false;
    try {
      const file = pathFor(work, path);
      if (e.content === null) return !existsSync(file);
      return existsSync(file) && readFileSync(file, "utf8") === e.content;
    } catch {
      return false;
    }
  });
}

export function verifyWorktree(root: string, work: string, storeRoot: string) {
  requireState(
    work.startsWith(storeRoot + "/delivery-") &&
      existsSync(work) &&
      realpathSync(work) === work &&
      lstatSync(join(work, ".git")).isFile(),
    "Unknown worktree.",
  );
  const common = (path: string) =>
    git(path, "rev-parse", "--path-format=absolute", "--git-common-dir");
  requireState(
    git(work, "rev-parse", "--show-toplevel") === work &&
      common(root) === common(work) &&
      git(work, "rev-parse", "--abbrev-ref", "HEAD") === "HEAD",
    "Expected an owned detached worktree.",
  );
}

export function tree(work: string) {
  tidy(work);
  git(work, "add", "-f", "-A", "--", ".");
  return git(work, "write-tree");
}

export type Candidate = {
  base: string;
  tree: string;
  commit: string;
  tests: string[];
  diff: string;
  digest: string;
  fileCount?: number;
};

export function freeze(
  work: string,
  base: string,
  attempt: number,
  allow: string[],
): Candidate {
  const frozen = tree(work);
  const paths = git(
    work,
    "diff",
    "--no-renames",
    "--name-only",
    "-z",
    base,
    frozen,
  )
    .split("\0")
    .filter(Boolean);
  requireState(
    paths.length && paths.every((path) => allow.includes(path)),
    "The patch must change at least one file and stay within the work scope.",
  );
  const tests = paths.filter(
    (p) => /\.test\.[cm]?js$/.test(p) && !git(work, "ls-tree", base, "--", p),
  );
  const diff = git(
    work,
    "diff",
    "--no-ext-diff",
    "--no-textconv",
    "--no-renames",
    "--binary",
    base,
    frozen,
  );
  const commit = git(
    work,
    "commit-tree",
    frozen,
    "-p",
    base,
    "-m",
    "Herdr delivery attempt " + attempt,
  );
  requireState(
    git(work, "rev-parse", "--abbrev-ref", "HEAD") === "HEAD",
    "Detached worktree required.",
  );
  git(work, "update-ref", "--no-deref", "HEAD", commit);
  return {
    base,
    tree: frozen,
    fileCount: paths.length,
    commit,
    tests,
    diff,
    digest: hash(canonical({ base, tree: frozen })),
  };
}

export function materialize(
  work: string,
  dest: string,
  candidate: ReturnType<typeof freeze>,
  regression: boolean,
) {
  const ref = regression ? candidate.base : candidate.tree;
  const index = join(dirname(dest), "check.index");
  const env = Object.fromEntries(
    Object.entries(process.env).filter(([k]) => !k.startsWith("GIT_")),
  );
  const run = (...args: string[]) =>
    execFileSync("/usr/bin/git", ["-c", "core.hooksPath=/dev/null", ...args], {
      cwd: work,
      env: { ...env, GIT_INDEX_FILE: index },
      timeout: 30000,
      stdio: "pipe",
      maxBuffer: 256 * 1024 * 1024,
    });
  run("read-tree", ref);
  if (regression)
    run(
      "restore",
      "--staged",
      "--source=" + candidate.tree,
      "--",
      ...candidate.tests,
    );
  const regular = run("ls-files", "--stage", "-z")
    .toString()
    .split("\0")
    .filter((e) => /^100(644|755) /.test(e))
    .map((e) => e.slice(e.indexOf("\t") + 1));
  execFileSync(
    "/usr/bin/git",
    [
      "-c",
      "core.hooksPath=/dev/null",
      "checkout-index",
      "--stdin",
      "-z",
      "--prefix=" + realpathSync(dest) + "/",
    ],
    {
      cwd: work,
      env: { ...env, GIT_INDEX_FILE: index },
      timeout: 30000,
      stdio: "pipe",
      input: regular.map((p) => p + "\0").join(""),
    },
  );
  unlinkSync(index);
}

export function publish(root: string, branch: string, commit: string) {
  const ref = "refs/heads/" + branch;
  const current = git(root, "for-each-ref", "--format=%(objectname)", ref);
  if (!current) git(root, "update-ref", ref, commit, "0".repeat(commit.length));
  else
    requireState(
      current === commit,
      "Acceptance branch has a conflicting target.",
    );
}
