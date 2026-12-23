import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { join, dirname, relative, basename } from "node:path";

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

export function comparePanel(
  file: string,
  baseline: string,
  size: string,
  viewport: number,
) {
  const png = readFileSync(file);
  const scale = Math.round(png.readUInt32BE(16) / viewport);
  const [w, h] = size.split("x").map(Number);
  if (!w || !h || !scale || !Number.isFinite(scale))
    throw Error("Invalid panel dimensions");
  const width = w * scale,
    height = h * scale;
  const reference = readFileSync(baseline);
  for (const image of [reference, png])
    if (image.readUInt32BE(16) < width || image.readUInt32BE(20) < height)
      throw Error("Window smaller than panel for " + file);
  const diff = file.replace(/\.png$/, ".diff.png");
  const result = spawnSync(
    "magick",
    [
      "compare",
      "-metric",
      "AE",
      "-fuzz",
      "2%",
      "-gravity",
      "center",
      "-crop",
      width + "x" + height + "+0+0",
      baseline,
      file,
      "png:-",
    ],
    { maxBuffer: 32 * 1024 * 1024 },
  );
  if (result.error)
    throw Error(
      "ImageMagick is required to compare screenshots. " + result.error.message,
    );
  const changed = Number.parseFloat(result.stderr.toString());
  if ((result.status !== 0 && result.status !== 1) || !Number.isFinite(changed))
    throw Error("Image comparison failed: " + result.stderr);
  if (changed > width * height * 0.0005) {
    writeFileSync(diff, result.stdout);
    throw Error(
      basename(file) + " changed by " + changed + " pixels. See " + diff,
    );
  }
  console.log(
    basename(file) + " matches baseline (" + changed + " pixels changed)",
  );
}

export function checkScreens(home: string, shots: string[]) {
  const size = process.env.FACTORY_CAPTURE_SIZE;
  const mode = process.env.FACTORY_VISUAL_MODE;
  if (!size || !mode || mode === "update") return;
  const root = join(process.cwd(), "artifacts/screenshots");
  const errors: string[] = [];
  for (const file of shots) {
    const baseline = join(
      root,
      "baselines",
      relative(join(root, "visual"), file),
    );
    if (!existsSync(baseline) && mode === "auto") continue;
    try {
      comparePanel(
        file,
        baseline,
        size,
        Number(readFileSync(join(home, "viewport"), "utf8")),
      );
    } catch (e) {
      errors.push(String(e));
    }
  }
  if (errors.length) throw Error(errors.join("\n"));
}
