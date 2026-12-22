import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { herdrMachines } from "./herdr-machines.ts";

test("Desktop runner mappings follow Core ID and SSH target across a rename", (t) => {
  const directory = mkdtempSync(join(tmpdir(), "hf-inventory-"));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const binary = join(directory, "hc");
  writeFileSync(
    binary,
    '#!/bin/sh\n[ "$*" = "machine ls --json" ] || exit 1\ncat "$0.json"\n',
    { mode: 0o700 },
  );
  const machine = { id: "core-1", name: "studio", target: "studio-ssh" };
  const list = (machines: object[]) => {
    writeFileSync(binary + ".json", JSON.stringify({ machines }));
    return herdrMachines(binary);
  };
  const profiles = list([
    machine,
    { ...machine, name: "alternate address", target: "alternative" },
    { ...machine, name: "temporary", temporary: true },
    { ...machine, name: "provider", via: true },
    { ...machine, name: "herd", network: true },
    { ...machine, name: "blocked", blocked: true },
  ]);
  assert.equal(profiles.length, 2);
  const [profile, second] = profiles;
  assert.ok(profile && second);
  assert.notEqual(profile.id, second.id);
  assert.deepEqual(list([{ ...machine, name: "renamed" }]), [
    { ...profile, label: "renamed" },
  ]);
  assert.deepEqual(list([{ name: "unknown", target: "unknown" }]), []);
  assert.deepEqual(herdrMachines(join(directory, "missing")), []);
});
