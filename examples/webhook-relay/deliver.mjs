import { spawn } from "node:child_process";
import {
  closeSync,
  lstatSync,
  mkdirSync,
  openSync,
  readdirSync,
  renameSync,
  rmSync,
} from "node:fs";
import { join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

const { values } = parseArgs({
  options: {
    inbox: { type: "string" },
    source: { type: "string", default: "github" },
    seconds: { type: "string", default: "5" },
    once: { type: "boolean", default: false },
  },
});
const seconds = Number(values.seconds);
if (!values.inbox || !(seconds >= 1 && seconds <= 3600)) {
  console.error(
    "Use --inbox DIR [--source NAME] [--seconds 1-3600] [--once] from the target checkout.",
  );
  process.exit(2);
}
const inbox = resolve(values.inbox);
const refused = join(inbox, "refused");
mkdirSync(refused, { recursive: true, mode: 0o700 });
const cli = fileURLToPath(new URL("../../src/cli.ts", import.meta.url));

function run(args, input) {
  return new Promise((done) => {
    const child = spawn(process.execPath, [cli, ...args], {
      stdio: [input, "ignore", "inherit"],
    });
    child.on("error", () => done(null));
    child.on("close", done);
  });
}

async function pass() {
  const names = readdirSync(inbox)
    .filter((name) => name.endsWith(".json") && !name.startsWith("."))
    .sort();
  for (const name of names) {
    const path = join(inbox, name);
    if (!lstatSync(path).isFile()) continue;
    const input = openSync(path, "r");
    let status;
    try {
      status = await run(["webhook", "receive", values.source], input);
    } finally {
      closeSync(input);
    }
    if (status === 0) {
      rmSync(path);
      console.log("Delivered " + name);
    } else if (status === 65) {
      renameSync(path, join(refused, name));
      console.log("Refused " + name);
    } else {
      console.log("Will retry " + name);
      return false;
    }
  }
  return (await run(["event", "tick"], "ignore")) === 0;
}

let failures = 0;
do {
  failures = (await pass()) ? 0 : failures + 1;
  if (!values.once)
    await delay(Math.min(seconds * 2 ** Math.min(failures, 6), 300) * 1000);
} while (!values.once);
process.exitCode = failures ? 1 : 0;
