import assert from "node:assert/strict";
import {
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
