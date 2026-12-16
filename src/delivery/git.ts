import { execFileSync } from "node:child_process";
import {
  chmodSync,
  existsSync,
  lstatSync,
  mkdirSync,
  realpathSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, relative } from "node:path";
import { CommandError } from "../contract.ts";
import { hash } from "../digest.ts";
import { canonical } from "../factory/profile.ts";

export function requireState(ok: unknown, message: string): asserts ok {
  if (!ok) throw new CommandError("conflict", message);
}

export function git(root: string, ...args: string[]) {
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
      "user.name=Herdr Factory",
      "-c",
      "user.email=herdr@localhost",
      "-c",
      "commit.gpgSign=false",
      ...args,
    ],
    {
      cwd: root,
      encoding: "utf8",
      timeout: 30000,
      stdio: ["ignore", "pipe", "pipe"],
      env,
    },
  ).trimEnd();
}

export function pathFor(root: string, path: string) {
  // Check each component before joining so ".." can never disappear during normalization.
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
      /^[\w. @()-]+$/.test(part) && part === part.trim(),
      "Use letters, numbers, internal spaces or . _ - @ ( ) in file names.",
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

export function approvedFiles(root: string, files: string[]) {
  const seen = new Set<string>();
  return files.map((file, index) => {
    try {
      const path = relative(root, pathFor(root, file));
      requireState(!seen.has(path), "Duplicate file. List each file once.");
      seen.add(path);
      return path;
    } catch (error) {
      if (!(error instanceof CommandError)) throw error;
      const name = file.length > 80 ? "…" + file.slice(-80) : file;
      throw new CommandError(
        error.code,
        `Allowed writes entry ${index + 1} (${JSON.stringify(name)}). ${error.message}`,
      );
    }
  });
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
    requireState(allow.includes(e.path), "Edit outside the approved files.");
    const path = pathFor(root, e.path);
    if (e.content === null) {
      if (existsSync(path)) unlinkSync(path);
    } else {
      mkdirSync(dirname(path), { recursive: true });
      writeFileSync(path, e.content);
      chmodSync(path, e.executable ? 0o755 : 0o644);
    }
  }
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
  git(work, "add", "-f", "-A", "--", ".");
  return git(work, "write-tree");
}

export function freeze(
  work: string,
  base: string,
  attempt: number,
  allow: string[],
) {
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
    "Candidate must change only approved files.",
  );
  const tests = paths.filter((p) => /\.test\.[cm]?js$/.test(p));
  requireState(
    tests.length && tests.every((p) => !git(work, "ls-tree", base, "--", p)),
    "Add a new regression test without changing existing tests.",
  );
  const diff = git(
    work,
    "diff",
    "--no-ext-diff",
    "--no-textconv",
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
  // Checkout through an isolated index. No Git metadata enters the test directory.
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
  const entries = run("ls-files", "--stage", "-z").toString().split("\0");
  requireState(
    entries.every((e) => !e || /^100(644|755) /.test(e)),
    "Checks require a tree of regular files.",
  );
  run("checkout-index", "--all", "--prefix=" + realpathSync(dest) + "/");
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
