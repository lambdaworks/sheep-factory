import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, copyFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { visualPlan, key, batches } from "../test/support/visual-plan.ts";

function changed() {
  const git = (...args) =>
    execFileSync("git", args, { encoding: "utf8" }).split("\0").filter(Boolean);
  return [
    ...new Set([
      ...git("diff", "--name-only", "-z", "HEAD", "--"),
      ...git("ls-files", "--others", "--exclude-standard", "-z"),
    ]),
  ];
}

function main(args) {
  const plan = visualPlan(args, args.includes("--changed") ? changed() : []);
  const isolated = args.includes("--isolated");
  const update = args.includes("--update-baselines");
  const root = "artifacts/screenshots";
  if (!plan.length) console.log("No changed UI files matched.");
  for (const { size, selected } of plan) {
    for (const group of batches(selected, isolated))
      console.log(size + " · " + group.map(key).join(" "));
  }
  if (args.includes("--list")) return;
  const updates = [];
  for (const { size, selected } of plan) {
    for (const item of selected) {
      const file = join(size, key(item) + ".png");
      const baseline = join(root, "baselines", file);
      if (args.includes("--compare") && !existsSync(baseline))
        throw Error("Missing baseline " + baseline);
      if (update) updates.push([join(root, "visual", file), baseline]);
    }
  }
  for (const { size, selected } of plan) {
    const files = [];
    if (selected.some((s) => s.section !== "workflow"))
      files.push("test/live/panel-activity.ts");
    if (selected.some((s) => s.section === "workflow"))
      files.push("test/live/panel-screenshots.ts");
    const result = spawnSync(
      process.execPath,
      [
        "--test",
        "--test-concurrency=1",
        "--test-name-pattern=renders distinct native frames|capture setup and workflow",
        ...files,
      ],
      {
        env: {
          ...process.env,
          FACTORY_CAPTURE_SIZE: size,
          FACTORY_VISUAL_IDS: JSON.stringify(selected.map(key)),
          FACTORY_VISUAL_ISOLATED: isolated ? "1" : "0",
          FACTORY_VISUAL_MODE: update
            ? "update"
            : args.includes("--compare")
              ? "compare"
              : "auto",
        },
        stdio: "inherit",
      },
    );
    if (result.error) throw result.error;
    if (result.status !== 0) process.exitCode = 1;
  }
  if (process.exitCode) return;
  for (const [file, baseline] of updates) {
    mkdirSync(dirname(baseline), { recursive: true });
    copyFileSync(file, baseline);
    console.log("Updated " + baseline);
  }
}
try {
  main(process.argv.slice(2));
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
