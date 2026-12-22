import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(
  process.argv[2] ?? fileURLToPath(new URL("..", import.meta.url)),
);
const knownDuplicates = [
  "docs/adr/0039-factory-compatibility.md",
  "docs/adr/0039-remote-control.md",
  "docs/plans/36-compatibility.md",
  "docs/plans/36-remote-control.md",
];
const firstCheckedSchema = 19;
const problems = [];
const read = (path) => readFileSync(join(root, path), "utf8");
const report = (path, message) => problems.push(path + ": " + message);
const between = (path, start, end) => {
  const text = read(path);
  const from = text.indexOf(start);
  const to = text.indexOf(end, from + start.length);
  if (from < 0 || to < 0) throw Error("Cannot find " + start + " in " + path);
  return text.slice(from, to);
};

const docs = readdirSync(join(root, "docs"), { recursive: true })
  .filter((path) => path.endsWith(".md"))
  .map((path) => "docs/" + path);
for (const path of ["AGENTS.md", "README.md", ...docs])
  for (const [, target] of read(path).matchAll(/\]\(([^)\s]+)\)/g)) {
    if (/^(https?:|mailto:|#)/.test(target)) continue;
    const file = decodeURIComponent(target.split("#")[0]);
    if (!existsSync(join(root, dirname(path), file)))
      report(path, "Broken link to " + target);
  }

for (const folder of ["docs/adr", "docs/plans"]) {
  const index = read("docs/README.md");
  const numbers = new Map();
  for (const name of readdirSync(join(root, folder)).sort()) {
    const path = folder + "/" + name;
    const number = /^(\d+)-.+\.md$/.exec(name)?.[1];
    if (!number) continue;
    if (!index.includes("(" + path.slice(5) + ")"))
      report(path, "Link it from docs/README.md");
    const other = numbers.get(number);
    if (
      other &&
      !(knownDuplicates.includes(path) && knownDuplicates.includes(other))
    )
      report(path, "Number already used by " + other);
    numbers.set(number, path);
  }
}

const migrations = between(
  "src/storage/database.ts",
  "const migrations = [",
  "];",
).match(/new URL\(/g).length;
const storage = read("docs/specs/03-storage.md");
for (let schema = firstCheckedSchema; schema <= migrations; schema++)
  if (!new RegExp("^Schema " + schema + "\\b", "m").test(storage))
    report("docs/specs/03-storage.md", "Describe schema " + schema);

const machine = between(
  "docs/state-machines.md",
  "## Delivery run",
  "\n## Runtime",
);
const states = between("src/delivery/records.ts", "  state:\n", ";");
for (const [, state] of states.matchAll(/"(\w+)"/g))
  if (!new RegExp("\\b" + state + "\\b").test(machine))
    report("docs/state-machines.md", "Describe delivery state " + state);

const notes = "docs/adr/0048-code-comments.md";
let file;
for (const line of read(notes)
  .split("## Decisions moved from the code")[1]
  .split("\n")) {
  const heading = /^`([^`]+)`$/.exec(line)?.[1];
  if (heading) {
    file = existsSync(join(root, heading)) ? heading : undefined;
    if (!file) report(notes, "Missing file " + heading);
  }
  const symbol = /^- `([\w$]+)`:/.exec(line)?.[1];
  if (file && symbol && !read(file).match(new RegExp("\\b" + symbol + "\\b")))
    report(notes, symbol + " is no longer in " + file);
}

if (problems.length) {
  console.error(problems.join("\n"));
  process.exitCode = 1;
} else console.log("Docs match the code.");
