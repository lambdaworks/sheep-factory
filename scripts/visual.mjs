import { spawnSync } from "node:child_process";
const sizes = process.argv.slice(2);
for (const size of sizes.length
  ? sizes
  : ["388x700", "522x600", "770x700", "820x700", "1040x740"]) {
  console.log("Capturing " + size);
  const result = spawnSync(
    process.execPath,
    [
      "--test",
      "--test-concurrency=2",
      "--test-name-pattern=renders distinct native frames|capture setup and workflow",
      "test/live/panel-activity.ts",
      "test/live/panel-screenshots.ts",
    ],
    {
      env: { ...process.env, FACTORY_CAPTURE_SIZE: size },
      stdio: "inherit",
    },
  );
  if (result.error) throw result.error;
  if (result.status !== 0) process.exitCode = 1;
}
