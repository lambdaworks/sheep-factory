import assert from "node:assert/strict";
import { test } from "node:test";
import { git } from "./git.ts";

test("commands never start detached maintenance in a repository", () => {
  assert.equal(
    git(process.cwd(), "config", "--get", "maintenance.auto"),
    "false",
  );
});
