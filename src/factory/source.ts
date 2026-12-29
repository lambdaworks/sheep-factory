import type { Diagnostic } from "./portable.ts";
import type { SchemaName } from "./resources.ts";
import { canonical } from "./profile.ts";
import {
  Ajv2020,
  type ErrorObject,
  type ValidateFunction,
} from "ajv/dist/2020.js";
import { parseDocument } from "yaml";
import {
  closeSync,
  constants,
  fstatSync,
  lstatSync,
  openSync,
  readFileSync,
  readdirSync,
  realpathSync,
} from "node:fs";
import { join, resolve } from "node:path";
import { hash } from "../digest.ts";

export const rootFile = "factory.yaml";
const vendor = new URL("../../vendor/open-factory/0.2.0/", import.meta.url);
export const localSchemas = new URL("../../schemas/", import.meta.url);
export const localSchemaNames = [
  "sheep-factory.schema.json",
  "herdr-benchmark-suite.schema.json",
  "herdr-benchmark-task.schema.json",
] as const;
const pin: { commit: string; version: string; sha256: Record<string, string> } =
  JSON.parse(readFileSync(new URL("pin.json", vendor), "utf8"));

export class FactoryError extends Error {
  diagnostic: Diagnostic;
  constructor(
    file: string,
    field: string,
    message: string,
    code: Diagnostic["code"] = "invalid",
  ) {
    super(message);
    this.diagnostic = { file, field, code, severity: "error", message };
  }
}

export function invalid(file: string, field: string, message: string): never {
  throw new FactoryError(file, field, message);
}

export function unsupported(
  file: string,
  field: string,
  message: string,
): never {
  throw new FactoryError(file, field, message, "unsupported");
}

export const upstream = {
  version: pin.version,
  commit: pin.commit,
  bundle: hash(canonical(pin.sha256)),
};
let schemas: Ajv2020 | undefined;
function validators() {
  if (schemas) return schemas;
  const ajv = new Ajv2020({
    strict: false,
    ownProperties: true,
    verbose: true,
  });
  for (const [name, bytes] of schemaFiles()) {
    if (name.endsWith(".json"))
      ajv.addSchema(JSON.parse(bytes.toString("utf8")), name);
  }
  schemas = ajv;
  return ajv;
}

export function schemaFiles() {
  const files = new Map<string, Buffer>();
  for (const [path, digest] of Object.entries(pin.sha256)) {
    const bytes = readFileSync(new URL(path, vendor));
    if (hash(bytes) !== digest)
      invalid(
        path,
        "/",
        "Restore the pinned schema bundle. A checksum differs.",
      );
    if (path === "LICENSE") files.set("LICENSE-open-factory", bytes);
    else if (path.startsWith("schemas/")) files.set(path.slice(8), bytes);
  }
  for (const name of localSchemaNames)
    files.set(name, readFileSync(new URL(name, localSchemas)));
  return files;
}

export function herdrControls<T>(
  name: "factory" | "benchmark-suite" | "benchmark-task",
) {
  const file =
    name === "factory"
      ? "sheep-factory.schema.json"
      : "herdr-" + name + ".schema.json";
  return validators().getSchema<T>(
    file + "#/$defs/controls",
  ) as ValidateFunction<T>;
}

export function schemaErrors(errors: ErrorObject[] | null | undefined) {
  return validators().errorsText(errors);
}

const profileKeywords = new Set([
  "additionalProperties",
  "const",
  "enum",
  "required",
]);
export function controlIssue(
  file: string,
  base: string,
  error: ErrorObject,
): never {
  const key: string | undefined =
    error.params.additionalProperty ?? error.params.missingProperty;
  const schema =
    error.keyword === "required"
      ? error.parentSchema?.properties?.[key!]
      : error.parentSchema;
  const field = base + error.instancePath + (key ? "/" + key : "");
  const message =
    schema?.errorMessage ?? "Correct this Herdr control. " + error.message;
  if (profileKeywords.has(error.keyword)) unsupported(file, field, message);
  invalid(file, field, message);
}

export function validateSchema<T>(
  file: string,
  name: SchemaName,
  data: unknown,
): T {
  const check = validators().getSchema<T>(name + ".schema.json")!;
  if (check(data)) return data as T;
  const problem = check.errors![0]!;
  const key =
    problem.params.additionalProperty ?? problem.params.missingProperty;
  invalid(
    file,
    problem.instancePath + (key ? "/" + key : "") || "/",
    "Correct this field for Open Factory 0.2.0. " + problem.message,
  );
}

function inspect(value: unknown, file: string, field: string, depth = 0) {
  if (depth > 60 || (typeof value === "number" && !Number.isFinite(value)))
    invalid(file, field, "Use finite values and a shallower YAML structure.");
  if (!value || typeof value !== "object") return;
  for (const [key, item] of Object.entries(value)) {
    if (["__proto__", "constructor", "prototype", "<<"].includes(key))
      invalid(file, field + "/" + key, "Rename this reserved mapping key.");
    if (
      key === "x-herdr" &&
      (depth !== 0 ||
        (file !== rootFile &&
          !/^benchmarks\/[^/]+\/(suite|tasks\/[^/]+)\.yaml$/.test(file)))
    )
      unsupported(
        file,
        field + "/" + key,
        "Put Herdr controls at the root of a factory, benchmark suite or task.",
      );
    inspect(item, file, field + "/" + key, depth + 1);
  }
}

export function mapping(
  file: string,
  text: string,
  frontmatter = false,
): Record<string, unknown> {
  try {
    const doc = parseDocument(text, {
      uniqueKeys: true,
      stringKeys: true,
      prettyErrors: true,
    });
    const issue = doc.errors[0] ?? doc.warnings[0];
    if (issue)
      invalid(
        file,
        "/",
        "Correct the YAML at line " +
          (issue.linePos?.[0]?.line ?? 1) +
          " (" +
          issue.code +
          ").",
      );
    if (frontmatter && !doc.contents) return {};
    const data = doc.toJS({ maxAliasCount: 0 });
    if (!data || typeof data !== "object" || Array.isArray(data))
      invalid(file, "/", "Use a YAML mapping.");
    inspect(data, file, "");
    return data;
  } catch (error) {
    if (error instanceof FactoryError) throw error;
    invalid(file, "/", "Use one YAML mapping without aliases or custom tags.");
  }
}

export function markdown(file: string, text: string, allowEmpty = false) {
  const match = /^---[ \t]*\n([\s\S]*?)^---[ \t]*\n([\s\S]*)$/m.exec(text);
  if (!match || match.index !== 0)
    invalid(
      file,
      "/",
      "Start the file with YAML frontmatter between two --- lines.",
    );
  const body = match[2]!.trim();
  if (!body && !allowEmpty)
    invalid(file, "/body", "Provide nonempty Markdown instructions.");
  return { meta: mapping(file, match[1]!, true), body };
}

const systemFile = /^(\.DS_Store|\._.*|Thumbs\.db|desktop\.ini|Icon\r)$/i;

export class Source {
  root: string;
  files = new Map<string, Buffer>();
  readonly skipped: string[] = [];
  private total = 0;
  readonly objects = new Map<string, Buffer>();
  private original?: Source;

  expanded() {
    const copy = new Source(this.root);
    copy.original = this;
    copy.files = new Map(this.files);
    return copy;
  }
  constructor(directory: string) {
    const path = resolve(directory);
    if (!lstatSync(path, { throwIfNoEntry: false })?.isDirectory())
      invalid(
        rootFile,
        "/",
        "Choose a real factory directory without a symlink at its root.",
      );
    this.root = realpathSync(path);
  }

  private path(file: string) {
    if (
      file.includes("\\") ||
      file.includes("\0") ||
      /^[A-Za-z]:/.test(file) ||
      file.split("/").some((part) => !part || part === "." || part === "..")
    )
      invalid(file, "/", "Use a relative path inside the factory.");
    let path = this.root;
    for (const part of file.split("/")) {
      path = join(path, part);
      if (lstatSync(path, { throwIfNoEntry: false })?.isSymbolicLink())
        invalid(
          file,
          "/",
          "Replace the symbolic link with a local file or directory.",
        );
    }
    return path;
  }

  entries(directory: string): string[] {
    if (this.original) {
      const prefix = directory ? directory + "/" : "";
      return [
        ...new Set([
          ...this.original.entries(directory),
          ...[...this.files.keys()]
            .filter((p) => p.startsWith(prefix))
            .map((p) => p.slice(prefix.length).split("/")[0]!),
        ]),
      ].sort();
    }
    const path = directory ? this.path(directory) : this.root;
    const stat = lstatSync(path, { throwIfNoEntry: false });
    if (!stat) return [];
    if (!stat.isDirectory()) invalid(directory, "/", "Use a directory here.");
    const names = readdirSync(path)
      .filter((name) => !systemFile.test(name))
      .sort();
    const unique = new Set<string>();
    for (const name of names) {
      const normalized = name.normalize("NFC").toLowerCase();
      if (unique.has(normalized))
        invalid(
          directory + "/" + name,
          "/",
          "Use distinct names across case and Unicode normalization.",
        );
      unique.add(normalized);
    }
    return names;
  }

  directory(file: string) {
    return (
      lstatSync(this.path(file), { throwIfNoEntry: false })?.isDirectory() ??
      false
    );
  }

  capture(file: string): Buffer {
    let bytes = this.files.get(file);
    if (!bytes) {
      if (this.original) return this.original.capture(file);
      const path = this.path(file);
      if (
        !lstatSync(path, { throwIfNoEntry: false })?.isFile() ||
        realpathSync(path) !== path
      )
        invalid(
          file,
          "/",
          "Provide a regular file inside the factory directory.",
        );
      const fd = openSync(
        path,
        constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
      );
      try {
        const stat = fstatSync(fd);
        if (
          !stat.isFile() ||
          stat.size > 1024 * 1024 ||
          this.total + stat.size > 8 * 1024 * 1024
        )
          unsupported(
            file,
            "/",
            "Use regular files up to 1 MiB and a factory up to 8 MiB.",
          );
        bytes = readFileSync(fd);
        this.total += bytes.length;
        this.files.set(file, bytes);
      } finally {
        closeSync(fd);
      }
    }
    return bytes;
  }

  read(file: string) {
    const bytes = this.capture(file);
    try {
      return new TextDecoder("utf-8", { fatal: true })
        .decode(bytes)
        .replace(/\r\n?/g, "\n");
    } catch {
      invalid(file, "/", "Save this file as UTF-8.");
    }
  }
}
