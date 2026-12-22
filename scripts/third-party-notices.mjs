import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const lock = JSON.parse(readFileSync(join(root, "package-lock.json"), "utf8"));
const notices = ["Third-party notices for Sheep Factory", ""];
for (const [path, pkg] of Object.entries(lock.packages)) {
  if (!path.startsWith("node_modules/") || pkg.dev) continue;
  const directory = join(root, path);
  const file = readdirSync(directory).find((name) =>
    /^licen[cs]e(?:\.[a-z]+)?$/i.test(name),
  );
  if (!file) throw Error("Missing license text for " + path);
  notices.push(
    path.split("node_modules/").at(-1) +
      " " +
      pkg.version +
      " (" +
      pkg.license +
      ")",
    readFileSync(join(directory, file), "utf8").trim(),
    "",
  );
}
const vendor = join(root, "vendor/open-factory");
for (const version of readdirSync(vendor).sort())
  notices.push(
    "Open Factory " + version,
    readFileSync(join(vendor, version, "LICENSE"), "utf8").trim(),
    "",
  );
const output = join(root, "THIRD-PARTY-NOTICES");
const content = notices.join("\n");
if (process.argv[2] === "--check") {
  if (readFileSync(output, "utf8") !== content)
    throw Error("Run npm run build:notices to update the third-party notices.");
} else writeFileSync(output, content);
