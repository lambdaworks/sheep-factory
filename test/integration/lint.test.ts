import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { test, type TestContext } from "node:test";

function fixture(t: TestContext) {
  const cwd = mkdtempSync(join(tmpdir(), "sheep-lint-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const put = (path: string, source: string) => {
    mkdirSync(join(cwd, dirname(path)), { recursive: true });
    writeFileSync(join(cwd, path), source);
  };
  const baseline = "scripts/comment-counts.json";
  put(baseline, "{}");
  const check = (...args: string[]) =>
    spawnSync(
      process.execPath,
      [resolve("scripts/check-source.mjs"), ...args],
      {
        cwd,
        encoding: "utf8",
      },
    );
  return { cwd, put, check, baseline };
}

test("comment counts can only decrease and ignore directives and literal text", (t) => {
  const { cwd, put, check, baseline } = fixture(t);
  const counts = () => JSON.parse(readFileSync(join(cwd, baseline), "utf8"));
  put(baseline, JSON.stringify({ "src/a.ts": 2, "src/deleted.ts": 1 }));
  put(
    "src/a.ts",
    '#!/usr/bin/env node\n// @ts-check\nconst s = "/* text */";\n/* existing */',
  );
  put("mod/check.js", "// generated");
  assert.match(check().stderr, /lint:prune/);
  assert.equal(check("--prune").status, 0);
  assert.deepEqual(counts(), { "src/a.ts": 1 });
  assert.equal(check().status, 0);
  put("src/a.ts", "// existing\n// new");
  const result = check("--prune");
  assert.equal(result.status, 1);
  assert.match(result.stderr, /src\/a.ts:2 .*ADR 0048/);
  assert.deepEqual(counts(), { "src/a.ts": 1 });
});

test("only mergeable imports from the same module are duplicates", (t) => {
  const { put, check } = fixture(t);
  const imports = [
    'import type { T } from "./a.ts";',
    'import type D from "./a.ts";',
    'import * as ns from "./a.ts";',
    'import { a } from "./a.ts";',
  ].join("\n");
  put("src/a.test.ts", imports);
  assert.equal(check().status, 0);
  put("src/a.test.ts", imports + '\nimport { b } from "./a.ts";');
  put("scripts/b.mjs", 'import "b"; import "b";');
  const result = check();
  assert.equal(result.status, 1);
  assert.match(result.stderr, /src\/a.test.ts:5 Duplicate import/);
  assert.match(result.stderr, /scripts\/b.mjs:1 Duplicate import/);
});

test("Biome enforces production and Desktop boundaries while allowing test imports", (t) => {
  const { cwd, put } = fixture(t);
  copyFileSync("biome.json", join(cwd, "biome.json"));
  put("src/storage/a.ts", 'import "../panel/bridge.ts";');
  put("src/storage/a.test.ts", 'import "../panel/bridge.ts";');
  put("src/b.ts", 'import "./b.test.ts";');
  put("mod/main.js", 'import "node:fs";');
  put("mod/check.js", "debugger;");
  const result = spawnSync(
    process.execPath,
    [
      resolve("node_modules/@biomejs/biome/bin/biome"),
      "lint",
      "--reporter=github",
    ],
    { cwd, encoding: "utf8" },
  );
  assert.equal(result.status, 1);
  assert.match(result.stdout, /src\/storage\/a.ts.*Keep core operations/);
  assert.match(result.stdout, /src\/b.ts.*Keep test helpers/);
  assert.match(result.stdout, /mod\/main.js.*Keep Node/);
  assert.doesNotMatch(result.stdout, /a\.test\.ts|mod\/check\.js/);
});
