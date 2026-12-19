import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { join, dirname } from "node:path";

// Override only the isolated copy. The native overlay drives on_size_change.
export function captureDirectory(main: string, section: string) {
  const size = process.env.FACTORY_CAPTURE_SIZE;
  const root = join(process.cwd(), "artifacts/screenshots");
  if (!size) {
    mkdirSync(root, { recursive: true });
    return mkdtempSync(join(root, section + "-"));
  }
  const match = /^(\d{3,4})x(\d{3,4})$/.exec(size);
  if (!match) throw Error("Use a panel size such as 388x700");
  const path = join(dirname(main), "mod.json");
  const config = JSON.parse(readFileSync(path, "utf8"));
  config.overlay = { width: Number(match[1]), height: Number(match[2]) };
  writeFileSync(path, JSON.stringify(config));
  const output = join(root, "visual", size, section);
  mkdirSync(output, { recursive: true });
  return output;
}

export function verifyPanelSize(home: string) {
  if (process.env.FACTORY_CAPTURE_SIZE) {
    const requested = process.env.FACTORY_CAPTURE_SIZE.split("x").map(Number);
    const actual = readFileSync(join(home, "panel-size"), "utf8")
      .split("x")
      .map(Number);
    assert.deepEqual(
      actual,
      requested.map((n) => n - 2),
      "Desktop must leave only the 1 px frame around the requested panel",
    );
  }
}
