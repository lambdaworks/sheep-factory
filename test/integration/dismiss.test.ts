import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { cpSync, existsSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { workspace } from "../support/checkout.ts";
import { git } from "../../src/delivery/git.ts";
import { seed, demoTask } from "../../src/delivery/demo.ts";
import { create } from "../../src/delivery/intake.ts";
import { dismiss } from "../../src/delivery/engine.ts";
import { stop } from "../../src/delivery/transitions.ts";
import { inboxRuns, load } from "../../src/delivery/records.ts";
import { resolveFactory } from "../../src/factory/resolve.ts";
import { importFactory } from "../../src/factory/revisions.ts";

function failedRun(t: TestContext, runId: string) {
  const { root, open, cwd } = workspace(t);
  const project = join(root, "app");
  seed(project);
  const dir = join(project, ".factory");
  cpSync(join(cwd, "examples/reminders"), dir, { recursive: true });
  git(project, "add", ".factory");
  git(project, "commit", "-qm", "Factory");
  const store = open(project);
  importFactory(store, resolveFactory(dir), true);
  const run = stop(store, create(store, runId, demoTask), "failed", "Stopped.");
  return { store, run };
}

test("dismissing a failed run removes its clean worktree and keeps history", (t) => {
  const { store, run } = failedRun(t, "gone");
  assert.ok(existsSync(run.work));
  const after = dismiss(store, "gone", run.version);
  assert.equal(existsSync(run.work), false);
  assert.equal(after.cleaned, true);
  assert.equal(after.dismissed?.kept, false);
  assert.equal(load(store, "gone").state, "failed");
  assert.equal(load(store, "gone").reason, "Stopped.");
  const listed = inboxRuns(store).find((r) => r.runId === "gone");
  assert.equal(listed?.dismissed, 1);
  assert.equal(listed?.worktreeKept, 0);
  assert.equal(listed?.hasPatch, 0);
  assert.throws(
    () => dismiss(store, "gone", after.version),
    /Only a failed or canceled run can be dismissed/,
  );
});

test("dismissing keeps a worktree that has changes", (t) => {
  const { store, run } = failedRun(t, "edited");
  writeFileSync(join(run.work, "notes.txt"), "mine");
  const after = dismiss(store, "edited", run.version);
  assert.equal(existsSync(join(run.work, "notes.txt")), true);
  assert.equal(after.dismissed?.kept, true);
  assert.equal(inboxRuns(store)[0]?.worktreeKept, 1);
  assert.notEqual(after.cleaned, true);
});

test("a stale version cannot dismiss", (t) => {
  const { store, run } = failedRun(t, "stale");
  assert.throws(() => dismiss(store, "stale", run.version - 1), /Run changed/);
});
