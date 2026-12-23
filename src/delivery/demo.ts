import { cpSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { git, type Edit } from "./git.ts";

export const buggy = `export function save(rows, request) {
  rows.push(request);
  return request;
}
`;

export const demoTask = {
  task: "Fix duplicate reminders after retrying a lost save response.",
  acceptance: "Saving the same request ID twice creates one reminder.",
  seconds: 30,
};

export function seed(root: string, options?: { factory: boolean }) {
  mkdirSync(root, { mode: 0o700 });
  git(root, "init", "-q", "-b", "main");
  writeFileSync(join(root, "reminders.mjs"), buggy);
  git(root, "add", "reminders.mjs");
  if (options?.factory) {
    cpSync(
      new URL("../../examples/reminders", import.meta.url),
      join(root, ".factory"),
      { recursive: true },
    );
    git(root, "add", ".factory");
  }
  git(root, "commit", "-qm", "Reproduce duplicate reminders");
  return { root, base: git(root, "rev-parse", "HEAD") };
}

export function demoEdits(attempt: number): Edit[] {
  const program = buggy.replace(
    "  rows.push",
    "  const saved = rows.find(row => row.id === request.id);\n  if (saved) return saved;\n  rows.push",
  );
  const test =
    `import test from "node:test";
import assert from "node:assert/strict";
import {save} from "./reminders.mjs";

test("a repeated save creates one reminder", () => {
  const rows = [];
  save(rows, {id: 1});
  save(rows, {id: 1});
  assert.equal(rows.length, 1);
});
` +
    (attempt > 1
      ? `
test("offline replay preserves the first write and distinct IDs", () => {
  const rows = [];
  const original = save(rows, {id: 1, title: "original"});
  save(rows, {id: 2});
  assert.equal(save(rows, {id: 1, title: "offline"}), original);
  assert.equal(rows.length, 2);
});
`
      : "");
  return [
    { path: "reminders.mjs", content: program, executable: false },
    { path: "retry.test.mjs", content: test, executable: false },
  ];
}

export function demoCommit(root: string, commit: string) {
  const files = git(
    root,
    "ls-tree",
    "--name-only",
    commit,
    "--",
    "reminders.mjs",
    "retry.test.mjs",
  );
  return (
    files === "reminders.mjs" &&
    git(root, "show", commit + ":reminders.mjs") === buggy.trimEnd()
  );
}

export function isDemo(root: string) {
  try {
    return demoCommit(root, "HEAD");
  } catch {
    return false;
  }
}
