import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync, execFileSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  rmSync,
  existsSync,
  readFileSync,
  realpathSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import {
  visualPlan,
  batches,
  steps,
  key,
  sizes,
  screens,
  sections,
  resolveScreen,
} from "../support/visual-plan.ts";
import { comparePanel } from "../support/visual.ts";
import { desktopLaunch } from "../support/desktop.ts";

test("macOS starts a separate background app with the private test home", (t) => {
  const home = realpathSync(mkdtempSync(join(tmpdir(), "private desktop-")));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const bundle = join(home, "Herdr.app");
  const dir = join(bundle, "Contents", "MacOS");
  mkdirSync(dir, { recursive: true });
  const binary = join(home, "herdr-app");
  writeFileSync(join(dir, "Herdr"), "");
  symlinkSync(join(dir, "Herdr"), binary);
  const env = { HERDR_APP_HOME: home, HC_SESSION: "private" };
  const launch = desktopLaunch(binary, env, "darwin", "0");
  assert.equal(launch.command, "/usr/bin/open");
  assert.deepEqual(launch.args, [
    "-n",
    "-g",
    "-W",
    "--env",
    "HERDR_APP_HOME=" + home,
    "--env",
    "HC_SESSION=private",
    bundle,
  ]);
  assert.equal(launch.background, true);
  assert.deepEqual(desktopLaunch(binary, env, "darwin", "1"), {
    command: binary,
    args: [],
    background: false,
  });
  assert.equal(desktopLaunch(binary, env, "linux", "0").command, binary);
  assert.throws(
    () => desktopLaunch(process.execPath, env, "darwin", "0"),
    /--foreground/,
  );
});

test("desktop scripts pass foreground mode to the tests without consuming screen IDs", () => {
  const run = (...flags: string[]) =>
    execFileSync(
      process.execPath,
      [
        "scripts/desktop.mjs",
        "-p",
        "process.env.FACTORY_DESKTOP_FOREGROUND + ':' + process.argv.slice(1)",
        "W02",
        ...flags,
      ],
      {
        encoding: "utf8",
        env: { ...process.env, FACTORY_DESKTOP_FOREGROUND: "0" },
      },
    ).trim();
  assert.equal(run(), "0:W02");
  assert.equal(run("--foreground"), "1:W02");
});

test("targeted captures keep qualified IDs distinct and share only compatible homes", () => {
  const [run] = visualPlan([
    "F19",
    "W02",
    "F20",
    "factory/F19",
    "workflow/F19",
    "imports/C01",
    "workflow/C01",
    "P02",
    "G03",
  ]);
  assert.ok(run);
  assert.equal(run.size, "820x700");
  assert.deepEqual(
    batches(run.selected, false).map((group) => group.map(key)),
    [
      ["factory/F19", "work/W02", "factory/F20"],
      ["workflow/F19", "workflow/C01"],
      ["imports/C01"],
      ["blueprints/P02", "gates/G03"],
    ],
  );
  assert.equal(batches(run.selected, true).length, 8);
  assert.deepEqual(steps("F44"), [43, 44]);
  assert.deepEqual(steps("F31"), [29, 30, 31]);
  assert.deepEqual(steps("W02"), [2]);
});
test("full visual matrix includes every registered fixture and accepts explicit sizes", () => {
  const all = visualPlan([]);
  assert.deepEqual(
    all.map((x) => x.size),
    sizes,
  );
  for (const { selected } of all) assert.deepEqual(selected, screens);
  for (const [section, prefix, count] of sections) {
    const fixture = readFileSync(
      "test/support/capture-" + section.toLowerCase() + ".js",
      "utf8",
    );
    assert.ok(fixture.includes('prefix = "' + prefix + '"'));
    assert.ok(fixture.includes("count = " + count + ";"));
  }
  assert.deepEqual(
    visualPlan(["388x700", "820x700"]).map((x) => x.size),
    ["388x700", "820x700"],
  );
  assert.throws(() => resolveScreen("F99"), /Unknown screen/);
  assert.throws(() => visualPlan(["--foo"]), /Unknown option/);
  assert.throws(() => visualPlan(["--update-baselines"]), /explicit/);
  assert.throws(
    () => visualPlan(["--update-baselines", "--compare", "F19"]),
    /explicit/,
  );
});
test("changed files select relevant screens and viewport overrides take precedence", () => {
  assert.deepEqual(
    visualPlan(["--changed"], ["docs/guide.md", "src/storage/store.ts"]),
    [],
  );
  const plan = visualPlan(
    ["--changed"],
    ["mod/views/intake.js", "mod/views/quality.js"],
  );
  assert.deepEqual(
    plan.map((x) => x.size),
    ["388x700", "820x700"],
  );
  assert.ok(
    plan[0]?.selected.every((x) => ["work", "launch"].includes(x.section)),
  );
  assert.ok(plan[1]?.selected.some((x) => x.id === "I02"));
  assert.deepEqual(
    visualPlan(["--changed", "W02", "522x600"], ["mod/views/intake.js"]).map(
      (x) => x.selected.map(key),
    ),
    [
      [
        ...["W02", "W03", "W13", "W14", "W17"].map((id) => "work/" + id),
        ...["U01", "U02", "U03", "U04"].map((id) => "launch/" + id),
      ],
    ],
  );
  assert.deepEqual(
    visualPlan(["--changed"], ["mod/ui.js"]).map((x) => x.size),
    sizes,
  );
});
test("visual CLI lists without opening a window and rejects missing baselines", (t) => {
  const cwd = mkdtempSync(join(tmpdir(), "missing-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const list = execFileSync(
    process.execPath,
    ["scripts/visual.mjs", "--list", "F19", "W02"],
    { encoding: "utf8" },
  );
  assert.equal(list.trim(), "820x700 · factory/F19 work/W02");
  const missing = spawnSync(
    process.execPath,
    [join(process.cwd(), "scripts/visual.mjs"), "--compare", "F19", "411x601"],
    { encoding: "utf8", cwd },
  );
  assert.equal(missing.status, 1);
  assert.match(missing.stderr, /Missing baseline/);
});
test("comparison ignores the desktop surround and flags visible panel changes", (t) => {
  if (spawnSync("magick", ["-version"]).error)
    return t.skip("ImageMagick unavailable");
  const dir = mkdtempSync(join(tmpdir(), "visual-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const baseline = join(dir, "reference.png"),
    file = join(dir, "capture.png");
  execFileSync("magick", ["-size", "300x300", "xc:black", baseline]);
  execFileSync("magick", [
    baseline,
    "-fill",
    "white",
    "-draw",
    "rectangle 0,0 15,15",
    file,
  ]);
  comparePanel(file, baseline, "100x100", 300);
  execFileSync("magick", [
    baseline,
    "-fill",
    "white",
    "-draw",
    "rectangle 120,120 160,160",
    file,
  ]);
  assert.throws(
    () => comparePanel(file, baseline, "100x100", 300),
    /changed by/,
  );
  assert.ok(existsSync(join(dir, "capture.diff.png")));
});
