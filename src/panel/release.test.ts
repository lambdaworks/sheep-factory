import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { marker, requireNode, signature } from "./install.ts";
import { releaseVersion, runtimeFiles, stageRuntime } from "./release.ts";

test("runtime installation preserves relative executables and installed builds", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "hf-release-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const source = join(dir, "download");
  const versions = join(dir, "versions");
  mkdirSync(source);
  for (const name of runtimeFiles)
    if (name.includes(".") || name === "THIRD-PARTY-NOTICES")
      writeFileSync(join(source, name), "fixture");
    else mkdirSync(join(source, name));
  mkdirSync(join(source, "node_modules/.bin"), { recursive: true });
  writeFileSync(join(source, "node_modules/helper"), "fixture");
  symlinkSync("../helper", join(source, "node_modules/.bin/helper"));
  const manifest = {
    version: "0.1.0-rc.1",
    build: "01234567-0123-4567-89ab-0123456789ab",
  };
  const metadata = (value: typeof manifest) =>
    writeFileSync(join(source, "release.json"), JSON.stringify(value));
  metadata(manifest);
  const runtime = stageRuntime(source, versions);
  assert.equal(stageRuntime(source, versions), runtime);
  metadata({ ...manifest, build: "01234567-0123-4567-89ab-ba9876543210" });
  assert.throws(() => stageRuntime(source, versions), /different artifact/);
  metadata({ ...manifest, version: "0.1.0-rc.2" });
  assert.notEqual(stageRuntime(source, versions), runtime);
  rmSync(source, { recursive: true });
  assert.equal(
    readFileSync(join(runtime, "node_modules/.bin/helper"), "utf8"),
    "fixture",
  );
  assert.equal(releaseVersion("../invalid"), false);
});

test("explicit Desktop home retires a legacy panel without removing the XDG copy", (t) => {
  const home = mkdtempSync(join(tmpdir(), "hf-release-home-"));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const xdg = join(home, "config");
  const legacy = join(home, ".config", "herdr-app");
  const legacyMod = join(legacy, "mods", "sheep-factory");
  const currentMod = join(xdg, "herdr-app", "mods", "sheep-factory");
  for (const mod of [legacyMod, currentMod]) {
    mkdirSync(mod, { recursive: true });
    writeFileSync(join(mod, marker), signature);
  }
  const uninstall = (override?: string) => {
    const env: NodeJS.ProcessEnv = {
      ...process.env,
      HOME: home,
      XDG_CONFIG_HOME: xdg,
    };
    delete env.HERDR_APP_HOME;
    if (override) env.HERDR_APP_HOME = override;
    return JSON.parse(
      execFileSync(
        process.execPath,
        [fileURLToPath(new URL("./release.ts", import.meta.url)), "uninstall"],
        { env, encoding: "utf8" },
      ),
    );
  };

  const retired = uninstall(legacy);
  assert.equal(retired.dest, legacyMod);
  assert.equal(retired.removed, true);
  assert.equal(readFileSync(join(retired.previous, marker), "utf8"), signature);
  assert.equal(existsSync(legacyMod), false);
  assert.equal(readFileSync(join(currentMod, marker), "utf8"), signature);
  assert.equal(uninstall().dest, currentMod);
  assert.equal(existsSync(currentMod), false);
});

test("installation names the required Node version when the current one is too old", () => {
  assert.throws(
    () => requireNode(undefined, "22.21.1"),
    /needs Node 24\.12\.0 or newer. This is Node 22\.21\.1/,
  );
  assert.throws(() => requireNode(undefined, "24.9.0"), /24\.12\.0/);
  for (const version of ["24.12.0", "24.19.0", "26.8.1"])
    requireNode(undefined, version);
});
