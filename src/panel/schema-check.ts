import { routeIssues } from "../factory/route-validation.ts";
import type { Factory } from "../factory/portable.ts";
import { automationIssues } from "../factory/automation.ts";
import { resourceSchema, type SchemaName } from "../factory/resources.ts";
// Instant schema checks for the Desktop editor. scripts/build-mod-check.mjs
// bundles this module with precompiled validators into mod/check.js, which
// runs inside Desktop without Node. The complete check still runs on save.
import {
  LineCounter,
  isMap,
  isPair,
  isScalar,
  isSeq,
  parseDocument,
  type Node,
} from "yaml";

export type SchemaError = {
  instancePath: string;
  schemaPath?: string;
  keyword: string;
  params: Record<string, unknown>;
  message?: string;
};
export type Validate = ((data: unknown) => boolean) & {
  errors?: SchemaError[] | null;
};
export type Validators = Record<
  | Exclude<
      SchemaName,
      "import" | "component-exports" | "benchmark-suite" | "benchmark-task"
    >
  | "imports"
  | "exportsManifest"
  | "suite"
  | "task",
  Validate
>;
// Corrective text from the local schemas, keyed by field pattern such as
// /x-herdr/checks/*.
export type Messages = Record<string, string>;
export type Issue = { line: number; field: string; message: string };

const limit = 20;
const frontmatter = /^---[ \t]*\n([\s\S]*?)^---[ \t]*\n([\s\S]*)$/m;

function validatorFor(path: string, validators: Validators) {
  const schema = resourceSchema(path);
  switch (schema) {
    case undefined:
      return null;
    case "import":
      return validators.imports;
    case "benchmark-task":
      return validators.task;
    case "benchmark-suite":
      return validators.suite;
    case "component-exports":
      return validators.exportsManifest;
    default:
      return validators[schema];
  }
}

function segments(pointer: string) {
  return pointer
    ? pointer
        .slice(1)
        .split("/")
        .map((s) => s.replace(/~1/g, "/").replace(/~0/g, "~"))
    : [];
}

// The deepest node on the path. A mapping entry reports its key's line, so a
// nested block points at its heading.
function locate(root: unknown, parts: string[]) {
  let node = root as Node | null | undefined;
  let found = node;
  for (const part of parts) {
    if (isMap(node)) {
      const pair = node.items.find(
        (p) => isPair(p) && isScalar(p.key) && String(p.key.value) === part,
      );
      if (!pair) break;
      found = (pair.key as Node) ?? found;
      node = pair.value as Node | null;
    } else if (isSeq(node)) {
      node = node.items[Number(part)] as Node | null;
      if (!node) break;
      found = node;
    } else break;
  }
  return found?.range?.[0] ?? 0;
}

function phrase(error: SchemaError, key: string | undefined) {
  const p = error.params;
  switch (error.keyword) {
    case "additionalProperties":
    case "unevaluatedProperties":
      return (
        "Remove " + JSON.stringify(key) + ". This field is not allowed here."
      );
    case "required":
      return "Add " + JSON.stringify(key) + ".";
    case "enum":
      return (
        "Use one of: " +
        (p.allowedValues as unknown[])
          .map((v) => JSON.stringify(v))
          .join(", ") +
        "."
      );
    case "const":
      return "Use " + JSON.stringify(p.allowedValue) + ".";
    case "oneOf":
    case "anyOf":
      return "Use one of the allowed forms for this field.";
    default:
      return "This value " + (error.message ?? "is not valid") + ".";
  }
}

const isChoice = (e: SchemaError) =>
  e.keyword === "oneOf" || e.keyword === "anyOf";

// A failed oneOf reports the errors of every alternative. Keep only the
// alternative with the fewest errors, the form the owner most likely meant.
// Alternatives behind a $ref carry another file's schema path, so the type
// merge in reduce() covers those.
function closestAlternative(errors: SchemaError[]) {
  let remaining = errors;
  for (const choice of errors.filter(isChoice)) {
    const prefix = choice.schemaPath + "/";
    const branches = new Map<string, SchemaError[]>();
    for (const e of remaining) {
      if (!e.schemaPath?.startsWith(prefix)) continue;
      const branch = e.schemaPath.slice(prefix.length).split("/")[0]!;
      branches.set(branch, [...(branches.get(branch) ?? []), e]);
    }
    if (!branches.size) continue;
    const best = [...branches.values()].reduce((a, b) =>
      b.length < a.length ? b : a,
    );
    remaining = remaining.filter(
      (e) => !e.schemaPath?.startsWith(prefix) || best.includes(e),
    );
  }
  return remaining;
}

// Keeps the errors an owner can act on: the closest oneOf alternative, or a
// single list of accepted types when every alternative failed on type.
function reduce(errors: SchemaError[]) {
  const byPath = new Map<string, SchemaError[]>();
  for (const e of closestAlternative(errors)) {
    if (e.keyword === "if") continue;
    byPath.set(e.instancePath, [...(byPath.get(e.instancePath) ?? []), e]);
  }
  const kept: SchemaError[] = [];
  for (const [path, list] of byPath) {
    const choice = list.some(isChoice);
    const types = list.filter((e) => e.keyword === "type");
    const other = list.filter(
      (e) =>
        e.keyword !== "type" &&
        !isChoice(e) &&
        !(types.length && e.keyword === "not"),
    );
    if (choice && other.length) kept.push(...other);
    else if (types.length) {
      const accepted = [
        ...new Set(types.flatMap((e) => String(e.params.type).split(","))),
      ];
      kept.push(...other, {
        instancePath: path,
        keyword: "type",
        params: {},
        message: "must be " + accepted.join(" or "),
      });
    } else kept.push(...list);
  }
  return kept;
}

export function createChecker(validators: Validators, messages: Messages) {
  return function check(path: string, source: string): Issue[] {
    const validate = validatorFor(path, validators);
    if (!validate && !path.endsWith(".yaml")) return [];
    let text = source.replace(/\r\n?/g, "\n");
    let offset = 0;
    if (path.endsWith(".md")) {
      const match = frontmatter.exec(text);
      if (!match || match.index !== 0)
        return [
          {
            line: 1,
            field: "/",
            message:
              "Start the file with YAML frontmatter between two --- lines.",
          },
        ];
      text = match[1]!;
      offset = 1;
    }
    const counter = new LineCounter();
    const doc = parseDocument(text, {
      lineCounter: counter,
      uniqueKeys: true,
      stringKeys: true,
      prettyErrors: false,
    });
    const line = (at: number) => counter.linePos(at).line + offset;
    // Later syntax errors usually follow from the first one.
    const syntax = doc.errors[0];
    if (syntax)
      return [
        {
          line: line(syntax.pos[0]),
          field: "/",
          message: syntax.message.split("\n")[0]! + ".",
        },
      ];
    if (!validate) return [];
    let data: unknown;
    try {
      data = doc.toJS({ maxAliasCount: 0 }) ?? {};
    } catch {
      return [
        {
          line: 1 + offset,
          field: "/",
          message: "Use one YAML mapping without aliases or custom tags.",
        },
      ];
    }
    if (resourceSchema(path) === "automation") {
      const problems = automationIssues(data);
      if (problems.length)
        return problems.slice(0, limit).map((issue) => ({
          ...issue,
          line: line(locate(doc.contents, segments(issue.field))),
        }));
    }
    if (validate(data)) {
      if (path !== "factory.yaml") return [];
      return routeIssues((data as Factory).blueprint)
        .map((issue) => ({
          ...issue,
          line: line(locate(doc.contents, segments(issue.field))),
        }))
        .sort((a, b) => a.line - b.line)
        .slice(0, limit);
    }
    const seen = new Set<string>();
    const issues: Issue[] = [];
    for (const error of reduce(validate.errors ?? [])) {
      const key = (error.params.additionalProperty ??
        error.params.unevaluatedProperty ??
        error.params.missingProperty) as string | undefined;
      const parts = segments(error.instancePath);
      const field = "/" + [...parts, ...(key ? [key] : [])].join("/");
      const pattern = (list: string[]) =>
        "/" + list.map((s) => (/^\d+$/.test(s) ? "*" : s)).join("/");
      // An unknown key reads best as a removal; other failures use the
      // schema's corrective text when it has one.
      const message =
        (error.keyword === "required" && key
          ? messages[pattern([...parts, key])]
          : undefined) ??
        (key && error.keyword !== "required"
          ? undefined
          : messages[pattern(parts)]) ??
        phrase(error, key);
      const at = line(
        locate(
          doc.contents,
          key && error.keyword !== "required" ? [...parts, key] : parts,
        ),
      );
      const id = at + "\0" + message;
      if (seen.has(id)) continue;
      seen.add(id);
      issues.push({ line: at, field, message });
    }
    return issues.sort((a, b) => a.line - b.line).slice(0, limit);
  };
}

// Keep comments and formatting intact. Only split where both views can be
// represented by contiguous ranges of the original document.
export function blueprintOffset(text: string) {
  const doc = parseDocument(text, { stringKeys: true });
  const root = doc.contents;
  if (doc.errors.length || !isMap(root) || root.flow) return null;
  const key = root.items.at(-1)?.key;
  if (!isScalar(key) || key.value !== "blueprint" || !key.range) return null;
  const i = key.range[0];
  return i > 0 && text[i - 1] === "\n" ? i : null;
}
