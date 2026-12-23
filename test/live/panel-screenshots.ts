import { journey, selectedScreens, batches } from "../support/visual-plan.ts";
import {
  captureDirectory,
  verifyPanelSize,
  checkScreens,
} from "../support/visual.ts";
import assert from "node:assert/strict";
import { cpSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { privateDesktop } from "../support/desktop.ts";

const selected = selectedScreens()?.filter((s) => s.section === "workflow");
const groups = selected
  ? batches(selected, process.env.FACTORY_VISUAL_ISOLATED === "1").map(
      (batch) => batch.map((s) => s.id),
    )
  : [journey];
for (const ids of groups)
  test(
    "capture setup and workflow in a private native window" +
      (selected ? " " + ids.join(" ") : ""),
    async (t) => {
      const end = Math.max(...ids.map((id) => journey.indexOf(id))) + 1;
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
        readFileSync(config, "utf8").replace(
          "workerDefaults:",
          "agentDefaults:",
        ),
      );
      mkdirSync(join(home, "unsupported", "webhooks"), { recursive: true });
      writeFileSync(
        join(home, "unsupported", "webhooks", "alerts.yaml"),
        "secretName: ALERT\n",
      );
      mkdirSync(join(home, "unresolved", "imports"));
      writeFileSync(
        join(home, "unresolved", "imports", "shared.yml"),
        "source: acme/components@stable\nautomations:\n  include:\n    - nightly\n",
      );
      mkdirSync(join(home, "reminders", "ops", "factory"), { recursive: true });
      writeFileSync(
        join(home, "mods/sheep-factory/journey.js"),
        "export const fixture=" +
          JSON.stringify(join(process.cwd(), "examples/reminders")) +
          ",limit=" +
          end +
          ";",
      );
      cpSync(new URL("../support/capture-panel.js", import.meta.url), path);
      const output = captureDirectory(path, "workflow");
      const { remote, waitFor } = await open();
      console.log("Native screenshots in " + output);
      let previous: Buffer | undefined;
      const screens = [...journey.slice(0, end), "done"];
      const shots: string[] = [];
      for (const [index, expected] of screens.entries()) {
        const marker = "frame-" + index;
        await waitFor(marker, 60000, () =>
          remote("shot", join(home, "wake.png")),
        );
        // Desktop creates the marker before its frame name is written.
        let name = readFileSync(join(home, marker), "utf8");
        for (let retry = 0; !name && retry < 40; retry++) {
          await delay(50);
          name = readFileSync(join(home, marker), "utf8");
        }
        assert.equal(name, expected);
        if (name === "done") break;
        if (!ids.includes(name)) {
          writeFileSync(join(home, marker + ".saved"), name);
          continue;
        }
        const path = join(output, name + ".png");
        remote("shot", path);
        shots.push(path);
        console.log(path);
        const png = readFileSync(path);
        assert.ok(
          png.length > 1000 && png.readUInt32BE(0) === 0x89504e47,
          name,
        );
        assert.ok(!previous?.equals(png), "Unchanged frame at " + name);
        previous = png;
        writeFileSync(join(home, marker + ".saved"), name);
      }
      verifyPanelSize(home);
      assert.equal(shots.length, ids.length);
      checkScreens(home, shots);
      assert.equal(call("delivery", "list").length, 0);
    },
  );
