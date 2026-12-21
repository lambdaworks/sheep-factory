import { captureDirectory, verifyPanelSize } from "../support/visual.ts";
import assert from "node:assert/strict";
import { cpSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { privateDesktop } from "../support/desktop.ts";

test("capture setup and workflow in a private native window", async (t) => {
  const { home, prepare, open, call } = privateDesktop(t);
  const path = prepare();
  cpSync("examples/reminders", join(home, "reminders", ".factory"), {
    recursive: true,
  });
  for (const id of ["warning", "unsupported", "unresolved"])
    cpSync("examples/reminders", join(home, id), { recursive: true });
  const config = join(home, "warning", "factory.yaml");
  writeFileSync(
    config,
    readFileSync(config, "utf8").replace("workerDefaults:", "agentDefaults:"),
  );
  mkdirSync(join(home, "unsupported", "automations", "daily"), {
    recursive: true,
  });
  writeFileSync(
    join(home, "unsupported", "automations", "daily", "automation.md"),
    "---\nenabled: false\ntriggers:\n  - provider: schedule\n    event: cron_fired\n    schedule:\n      cron: '0 2 * * 1-5'\n---\nReview recent changes to the reminders app.\n",
  );
  mkdirSync(join(home, "unresolved", "imports"));
  writeFileSync(
    join(home, "unresolved", "imports", "shared.yml"),
    "source: acme/components@stable\nautomations:\n  include:\n    - nightly\n",
  );
  mkdirSync(join(home, "reminders", "ops", "factory"), { recursive: true });
  writeFileSync(
    path,
    readFileSync(
      new URL("../support/capture-panel.js", import.meta.url),
      "utf8",
    ).replace(
      '"FACTORY_FIXTURE"',
      JSON.stringify(join(process.cwd(), "examples/reminders")),
    ),
  );

  const output = captureDirectory(path, "workflow");
  const { remote, waitFor } = await open();
  console.log("Native screenshots in " + output);
  let previous: Buffer | undefined;
  const screens = [
    "D04",
    "A01",
    "C01",
    "C03",
    "C02",
    "C02a",
    "C02b",
    "A02f",
    "C02c",
    "A02g",
    "D01a",
    "D02",
    "A02",
    "A02a",
    "A02b",
    "A02e",
    "A02c",
    "A03",
    "A02d",
    "L04a",
    "L04b",
    "L04c",
    "L04d",
    "L04e",
    "L04f",
    "L04g",
    "L04h",
    "L04i",
    "L04j",
    "A03-edited",
    "A04",
    "F19",
    "F19-edited",
    "F20",
    "F21",
    "F20-errors",
    "F20-stage-errors",
    "done",
  ];
  for (const [index, expected] of screens.entries()) {
    const marker = "frame-" + index;
    await waitFor(marker);
    // Desktop creates the marker before its frame name is written.
    let name = readFileSync(join(home, marker), "utf8");
    for (let retry = 0; !name && retry < 40; retry++) {
      await delay(50);
      name = readFileSync(join(home, marker), "utf8");
    }
    assert.equal(name, expected);
    if (name === "done") break;
    await delay(450);
    const path = join(output, name + ".png");
    remote("shot", path);
    const png = readFileSync(path);
    assert.ok(png.length > 1000 && png.readUInt32BE(0) === 0x89504e47, name);
    assert.ok(!previous?.equals(png), "Unchanged frame at " + name);
    previous = png;
    writeFileSync(join(home, marker + ".saved"), name);
  }
  verifyPanelSize(home);
  assert.equal(call("delivery", "list").length, 0);
});
