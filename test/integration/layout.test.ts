import assert from "node:assert/strict";
import { mkdirSync, writeFileSync, readFileSync, symlinkSync } from "node:fs";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { hash } from "../../src/digest.ts";
import { planLayout, rollbackLayout } from "../../src/panel/layout.ts";
import { workspace } from "../support/checkout.ts";

function fixture(t: TestContext) {
  const { root } = workspace(t);
  for (const dir of [
    "layouts",
    "mods/sheep-factory",
    "mods/sheep-factory-spaces",
  ])
    mkdirSync(join(root, dir), { recursive: true });
  const write = (path: string, source: string) =>
    writeFileSync(join(root, path), source);
  const active = (layout: string) =>
    write("shared.json", JSON.stringify({ layout }));
  const source =
    JSON.stringify(
      {
        title: "My workspace",
        preview: "layouts/custom.svg",
        children: [
          {
            id: "sidebar",
            children: [
              {
                id: "spaces",
                content: { mod: "machine-spaces", props: { part: "spaces" } },
              },
              { id: "other", content: { mod: "machine-spaces" } },
            ],
          },
          { id: "tabs", content: { mod: "account-tabs" } },
          { id: "tools", content: { mod: "other-plugin" } },
        ],
      },
      null,
      4,
    ) + "\n";
  const file = "layouts/machine-monitor.json";
  write(file, source);
  active("machine-monitor");
  const plan = (remove = false) => planLayout(root, true, remove);
  return { root, source, file, active, write, plan };
}

test("the normal install updates only the two selected slots and preserves later edits", (t) => {
  const { plan, source, file, write, active } = fixture(t);
  const { target, edits } = plan();
  const result = source
    .replace('"machine-spaces"', '"sheep-factory-spaces"')
    .replace('"account-tabs"', '"sheep-factory-tabs"');
  assert.deepEqual(edits, [{ file, source, result }]);
  write("mods/sheep-factory/.layout.json", JSON.stringify(target));
  write(file, result);
  assert.deepEqual(plan().edits, []);
  write(
    file,
    result
      .replace("other-plugin", "custom-plugin")
      .replace("sheep-factory-tabs", "new-tabs"),
  );
  assert.throws(() => plan(), /Spaces or Tabs changed/);
  active("main");
  assert.equal(
    plan(true).edits[0]?.result,
    source
      .replace("other-plugin", "custom-plugin")
      .replace("account-tabs", "new-tabs"),
  );
});

test("shipped and unknown layouts keep the palette without generating another view", (t) => {
  const { active, plan, source, write } = fixture(t);
  write("layouts/main.json", source);
  write("layouts/custom.json", source.replace("account-tabs", "unknown"));
  write("installed.json", JSON.stringify({ "layout:machine-monitor": {} }));
  for (const name of ["main", "machine-monitor", "custom", "missing"]) {
    active(name);
    assert.equal(plan().target, undefined);
    assert.deepEqual(plan().edits, []);
  }
});

test("only an unchanged, previously managed view can be retired on upgrade", (t) => {
  const { active, plan, write, source } = fixture(t);
  write("layouts/sheep-factory.json", source);
  assert.equal(plan().retire, undefined);
  write("mods/sheep-factory/.spaces", "sheep-factory v1\n");
  active("sheep-factory");
  assert.throws(() => plan(), /edited/);
  write("mods/sheep-factory-spaces/.layout-digest", hash(source));
  const migration = plan();
  assert.equal(migration.target?.name, "machine-monitor");
  assert.equal(migration.switchTo, "machine-monitor");
  assert.equal(migration.retire, source);
  write("layouts/sheep-factory.json", source + "\n");
  assert.throws(() => plan(), /edited/);
  assert.throws(() => plan(true), /edited/);
});

test("rollback preserves a concurrent edit and keeps the original backup", (t) => {
  const { root } = workspace(t);
  const path = join(root, "workspace.json"),
    backup = join(root, "before.json");
  writeFileSync(backup, "original");
  writeFileSync(path, "new edit");
  assert.equal(rollbackLayout(path, backup, "installed"), false);
  assert.equal(readFileSync(path, "utf8"), "new edit");
  assert.equal(readFileSync(backup, "utf8"), "original");
  writeFileSync(path, "installed");
  assert.equal(rollbackLayout(path, backup, "installed"), true);
  assert.equal(readFileSync(path, "utf8"), "original");
});

test("a matching layout digest cannot authorize a foreign or linked installation marker", (t) => {
  const { root, source, write, plan } = fixture(t);
  write("layouts/sheep-factory.json", source);
  write("mods/sheep-factory-spaces/.layout-digest", hash(source));
  const marker = join(root, "mods/sheep-factory/.spaces");
  write("owner", "sheep-factory v1\n");
  symlinkSync(join(root, "owner"), marker);
  assert.throws(() => plan(), /marker/);
  assert.throws(() => plan(true), /marker/);
  const other = fixture(t);
  other.write("mods/sheep-factory/.spaces", "unmanaged");
  assert.throws(() => other.plan(), /marker/);
});
