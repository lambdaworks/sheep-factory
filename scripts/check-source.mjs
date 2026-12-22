import { globSync, readFileSync, writeFileSync } from "node:fs";
import { parseSync } from "oxc-parser";

const baseline = "scripts/comment-counts.json";
const counts = JSON.parse(readFileSync(baseline, "utf8"));
const prune = process.argv.includes("--prune");
const directive = /^\s*(@ts-|eslint-|prettier-ignore|biome-ignore\b)/;
const files = globSync(
  "{src,mod,test,scripts,examples/herdr-panes,examples/webhook-relay}/**/*.{js,mjs,ts}",
  { exclude: ["mod/check.js"] },
);

function report(message) {
  console.error(message);
  process.exitCode = 1;
}

function importForm(node) {
  const last = node.specifiers.at(-1);
  if (!last) return "side-effect";
  if (last.type === "ImportNamespaceSpecifier") return "namespace";
  if (last.type === "ImportDefaultSpecifier") return "default";
  return "named";
}

function canMerge(a, b, typeOnly) {
  if (a !== "named" && b !== "named") return true;
  const other = a === "named" ? b : a;
  return other !== "namespace" && !(typeOnly && other === "default");
}

function checkImports(parsed, issue) {
  const names = parsed.module.staticImports.map((i) =>
    i.moduleRequest.value.trim(),
  );
  if (new Set(names).size === names.length) return;
  const seen = new Map();
  for (const node of parsed.program.body) {
    if (node.type !== "ImportDeclaration") continue;
    const name = node.source.value.trim();
    const key = node.importKind + ":" + name;
    const forms = seen.get(key) ?? [];
    const form = importForm(node);
    if (
      forms.some((other) => canMerge(form, other, node.importKind === "type"))
    )
      issue(node.start, "Duplicate import from " + name);
    forms.push(form);
    seen.set(key, forms);
  }
}

const actual = new Map();
for (const path of files) {
  const source = readFileSync(path, "utf8");
  const parsed = parseSync(path, source);
  const issue = (start, message) => {
    const line = source.slice(0, start).split("\n").length;
    report(path + ":" + line + " " + message);
  };
  if (parsed.errors.length) {
    report(path + ": " + parsed.errors[0].message);
    continue;
  }
  checkImports(parsed, issue);
  const comments = parsed.comments.filter((c) => !directive.test(c.value));
  const allowed = counts[path] ?? 0;
  for (const comment of comments.slice(allowed))
    issue(comment.start, "Remove this comment. See ADR 0048.");
  if (comments.length) actual.set(path, comments.length);
}
let changed = false;
for (const [path, allowed] of Object.entries(counts)) {
  const count = actual.get(path) ?? 0;
  if (count >= allowed) continue;
  if (!prune)
    report(path + ": Run npm run lint:prune to lower the comment count.");
  if (count) counts[path] = count;
  else delete counts[path];
  changed = true;
}
if (prune && !process.exitCode && changed)
  writeFileSync(baseline, JSON.stringify(counts, null, 2) + "\n");
