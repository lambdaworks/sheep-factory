import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { herdrCore } from "../src/runtime/core.ts";
import { probe } from "../src/delivery/isolation.ts";

function check(name, inspect, optional = false) {
  try {
    const value = inspect();
    if (value) {
      console.log("OK", name, value);
      return;
    }
  } catch {}
  console.log(optional ? "OPTIONAL" : "FAIL", name);
  if (!optional) process.exitCode = 1;
}

function version(command) {
  const result = spawnSync(command, ["--version"], {
    encoding: "utf8",
    timeout: 5000,
  });
  return (
    result.status === 0 &&
    (result.stdout || result.stderr).trim().split("\n")[0]
  );
}

const minimum = JSON.parse(
  readFileSync(new URL("../package.json", import.meta.url), "utf8"),
).engines.node.slice(2);
const pinned = readFileSync(
  new URL("../.nvmrc", import.meta.url),
  "utf8",
).trim();
check("Node >= " + minimum, () => {
  const current = process.versions.node;
  return (
    current.localeCompare(minimum, "en", { numeric: true }) >= 0 &&
    (current === pinned
      ? current
      : current + " (development version " + pinned + ")")
  );
});
check("Git", () => version("/usr/bin/git"));
if (process.platform === "darwin")
  check("Command Line Tools", () => version("/usr/bin/clang"));
check(
  process.platform === "linux"
    ? "Linux offline worker sandbox"
    : "macOS worker sandbox",
  () => probe() && "isolated Node started",
);
check(
  "Herdr Core for live tests",
  () => {
    const { version, commands } = herdrCore().capabilities();
    return Object.values(commands).every(Boolean) && version;
  },
  true,
);
check("Herdr Desktop for native tests", () => version("herdr-app"), true);
