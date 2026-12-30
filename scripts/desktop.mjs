import { spawnSync } from "node:child_process";

const args = process.argv.slice(2);
if (args.includes("--foreground")) process.env.FACTORY_DESKTOP_FOREGROUND = "1";
const result = spawnSync(
  process.execPath,
  args.filter((arg) => arg !== "--foreground"),
  { stdio: "inherit" },
);
if (result.error) throw result.error;
process.exitCode = result.status ?? 1;
