import { factoryLogin } from "../../src/delivery/codex.ts";
import { spawnSync } from "node:child_process";
import { test } from "node:test";
import assert from "node:assert/strict";
import { probe, isolated, scratch } from "../../src/delivery/isolation.ts";
import { join } from "node:path";
import {
  mkdirSync,
  symlinkSync,
  realpathSync,
  mkdtempSync,
  writeFileSync,
  rmSync,
} from "node:fs";
test("check workers cannot write owner storage or launch the CLI", () => {
  const dir = scratch();
  try {
    const result = isolated(dir, ["-e", "console.log('ok')"]);
    assert.equal(
      result.stdout.trim(),
      "ok",
      JSON.stringify([
        result.status,
        result.signal,
        result.stderr,
        result.error,
      ]),
    );
    assert.ok(probe());
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("API profile can write a scratch answer but cannot reach sibling files or invoke the CLI", () => {
  const parent = scratch(),
    cwd = mkdtempSync(join(parent, "api-"));
  const previous = process.env.CODEX_API_KEY;
  try {
    process.env.CODEX_API_KEY = "test-only";
    writeFileSync(join(parent, "store"), "owner");
    const result = isolated(
      cwd,
      [
        "-e",
        `
     const fs=require("node:fs"),assert=require("node:assert/strict");
     fs.writeFileSync("answer.json","{}");
     assert.throws(()=>fs.readFileSync("../store"),/EPERM|EACCES/);
     assert.throws(()=>fs.writeFileSync("../store","forged"),/EPERM|EACCES/);
     assert.throws(()=>require("node:child_process").execFileSync(process.execPath,["-v"]),/EPERM|EACCES/);
   `,
      ],
      "",
      realpathSync(process.execPath),
    );
    assert.equal(result.status, 0, result.stderr || result.signal || "");
    const profile = join(parent, "codex-login");
    mkdirSync(profile, { mode: 0o700 });
    const check = isolated(
      cwd,
      [
        "-e",
        `
      const fs=require("node:fs"),assert=require("node:assert/strict");
      assert.equal(process.env.CODEX_API_KEY,undefined);
      fs.writeFileSync(process.env.CODEX_HOME+"/marker","test");
      assert.throws(()=>fs.readFileSync("../store"),/EPERM|EACCES/);
      assert.throws(()=>fs.writeFileSync("../store","forged"),/EPERM|EACCES/);
    `,
      ],
      "",
      realpathSync(process.execPath),
      5000,
      { storeRoot: parent },
    );
    assert.equal(check.status, 0, check.stderr);
    const binary =
      process.env.SHEEP_FACTORY_CODEX ??
      spawnSync("/usr/bin/which", ["codex"], {
        encoding: "utf8",
      }).stdout?.trim();
    if (binary) {
      const version = isolated(cwd, ["--version"], "", realpathSync(binary));
      assert.equal(version.status, 0, version.stderr || version.signal || "");
      assert.match(version.stdout, /codex-cli/);
      assert.equal(factoryLogin(parent, realpathSync(binary)), "missing");
    }
    symlinkSync(join(parent, "store"), join(profile, "auth.json"));
    assert.equal(factoryLogin(parent, process.execPath), "unavailable");
  } finally {
    if (previous === undefined) delete process.env.CODEX_API_KEY;
    else process.env.CODEX_API_KEY = previous;
    rmSync(parent, { recursive: true, force: true });
  }
});
