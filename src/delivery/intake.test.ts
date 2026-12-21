import assert from "node:assert/strict";
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { checkLinuxRunnerDirectories } from "./intake.ts";

test("Linux runner paths need private state and protection from local replacement", (t) => {
  const parent = realpathSync(mkdtempSync(join(tmpdir(), "hf-path-policy-")));
  t.after(() => rmSync(parent, { recursive: true, force: true }));
  const dirs = {
    projectRoot: join(parent, "project"),
    root: join(parent, "state"),
  };
  mkdirSync(dirs.projectRoot, { mode: 0o755 });
  mkdirSync(dirs.root, { mode: 0o700 });
  checkLinuxRunnerDirectories(dirs);
  chmodSync(dirs.projectRoot, 0o775);
  assert.throws(() => checkLinuxRunnerDirectories(dirs), /service-owned/);
  chmodSync(dirs.projectRoot, 0o755);
  chmodSync(dirs.root, 0o755);
  assert.throws(
    () => checkLinuxRunnerDirectories(dirs),
    /private Factory state/,
  );
  chmodSync(dirs.root, 0o700);
  chmodSync(parent, 0o777);
  assert.throws(() => checkLinuxRunnerDirectories(dirs), /trusted parent/);
  chmodSync(parent, 0o1777);
  checkLinuxRunnerDirectories(dirs);
});
