import {
  lstatSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from "node:fs";
import { join, posix, resolve } from "node:path";
import { resourceSchema } from "./resources.ts";
import { invalid, rootFile, schemaFiles, upstream } from "./source.ts";

// Editors that use yaml-language-server (VS Code, Zed, Neovim and others)
// read the first-line comment and resolve its path relative to the file.
const marker = /^#\s*yaml-language-server:.*\n?/;
export const schemaFolder = ".schemas/open-factory-" + upstream.version;

function file(path: string) {
  return lstatSync(path, { throwIfNoEntry: false })?.isFile() ?? false;
}

function directory(path: string) {
  return lstatSync(path, { throwIfNoEntry: false })?.isDirectory() ?? false;
}

// The YAML documents this profile reads, each with its schema.
function documents(root: string) {
  const found: [string, string][] = [];
  if (file(join(root, rootFile)))
    found.push([rootFile, "sheep-factory.schema.json"]);
  for (const dir of ["imports", "runners", "webhooks", "settings"]) {
    const base = join(root, dir);
    if (!directory(base)) continue;
    for (const name of readdirSync(base).sort()) {
      const path = dir + "/" + name,
        schema = resourceSchema(path);
      if (schema && file(join(root, path)))
        found.push([path, schema + ".schema.json"]);
    }
  }
  const benchmarks = join(root, "benchmarks");
  if (!directory(benchmarks)) return found;
  for (const suite of readdirSync(benchmarks).sort()) {
    const base = "benchmarks/" + suite;
    if (file(join(root, base, "suite.yaml")))
      found.push([base + "/suite.yaml", "herdr-benchmark-suite.schema.json"]);
    if (!directory(join(root, base, "tasks"))) continue;
    for (const task of readdirSync(join(root, base, "tasks")).sort())
      if (task.endsWith(".yaml") && file(join(root, base, "tasks", task)))
        found.push([
          base + "/tasks/" + task,
          "herdr-benchmark-task.schema.json",
        ]);
  }
  return found;
}

export function modeline(document: string, schema: string) {
  const target = posix.relative(
    posix.dirname(document),
    schemaFolder + "/" + schema,
  );
  return "# yaml-language-server: $schema=" + target + "\n";
}

// Writes the schema bundle into the factory and points each YAML file at it.
// Rerunning replaces the bundle and the first-line comments in place.
export function writeSchemas(target: string) {
  const root = resolve(target);
  if (!directory(root) || !file(join(root, rootFile)))
    invalid(
      rootFile,
      "/",
      "Choose a factory directory containing factory.yaml.",
    );
  let path = root;
  for (const part of schemaFolder.split("/")) {
    path = join(path, part);
    const stat = lstatSync(path, { throwIfNoEntry: false });
    if (stat && !stat.isDirectory())
      invalid(
        schemaFolder,
        "/",
        "Replace this path with a directory. Links are not followed.",
      );
    if (!stat) mkdirSync(path);
  }
  const schemas = [];
  for (const [name, bytes] of schemaFiles()) {
    if (
      lstatSync(join(path, name), { throwIfNoEntry: false })?.isSymbolicLink()
    )
      invalid(schemaFolder + "/" + name, "/", "Replace the symbolic link.");
    writeFileSync(join(path, name), bytes);
    schemas.push(schemaFolder + "/" + name);
  }
  const annotated = [];
  for (const [document, schema] of documents(root)) {
    const full = join(root, document);
    const text = readFileSync(full, "utf8");
    const next = modeline(document, schema) + text.replace(marker, "");
    if (next !== text) {
      writeFileSync(full, next);
      annotated.push(document);
    }
  }
  return { directory: schemaFolder, schemas, annotated };
}
