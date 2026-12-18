import { Ajv } from "ajv";
import type { Edit } from "./git.ts";

export type Stage =
  "scope" | "analysis" | "build" | "regression" | "check" | "review";
export type Task = {
  bugId?: string;
  task: string;
  acceptance: string;
  seconds: number;
};
export type Finding = { severity: "blocking" | "note"; evidence: string };
export type Results = {
  scope: {
    behavior: string;
    reproduction: string;
    files: string[];
    routes: Record<
      "rework" | "accept" | "discard",
      { to: string; reason: string }
    >;
  };
  analysis: { summary: string };
  build: { edits: Edit[]; summary: string };
  regression: Check;
  check: Check;
  review: { summary: string; findings: Finding[] };
};
export type Check = {
  empty?: boolean;
  argv: string[];
  nodeVersion: string;
  exit: number;
  log: string;
  durationMs: number;
};
export type Input = {
  executionId: string;
  stage: Stage;
  attempt: number;
  adapter: "demo" | "codex";
  seconds: number;
  instructions: string;
  context: Record<string, unknown>;
  model: string;
  reasoning: string | null;
  binary?: string;
  auth?: import("./codex.ts").CodexAdapter["auth"];
  tests?: string[];
};

const object = (properties: Record<string, unknown>) => ({
  type: "object",
  properties,
  required: Object.keys(properties),
  additionalProperties: false,
});
const string = { type: "string", minLength: 1 };
const array = (items: unknown) => ({ type: "array", items });
const check = object({
  argv: array(string),
  nodeVersion: string,
  exit: { type: "integer", enum: [0, 1] },
  log: { type: "string" },
  durationMs: { type: "integer", minimum: 0 },
});
Object.assign(check.properties, { empty: { type: "boolean" } });
const route = object({ to: string, reason: string });
export const schemas = {
  scope: object({
    behavior: string,
    reproduction: string,
    files: array(string),
    routes: object({ rework: route, accept: route, discard: route }),
  }),
  analysis: object({ summary: { ...string, maxLength: 4096 } }),
  build: object({
    edits: array(
      object({
        path: string,
        content: { type: ["string", "null"] },
        executable: { type: "boolean" },
      }),
    ),
    summary: string,
  }),
  review: object({
    summary: string,
    findings: array(
      object({
        severity: { type: "string", enum: ["blocking", "note"] },
        evidence: string,
      }),
    ),
  }),
  regression: check,
  check,
};
const ajv = new Ajv({ ownProperties: true });
export function result<S extends Stage>(
  stage: S,
  executionId: string,
  inputDigest: string,
  value: unknown,
): Results[S] {
  const schema = object({
    executionId: { const: executionId },
    inputDigest: { const: inputDigest },
    stage: { const: stage },
    payload: schemas[stage],
  });
  const validate = ajv.compile<{ payload: Results[S] }>(schema);
  if (!validate(value)) throw Error("Invalid stage output");
  ajv.removeSchema(schema);
  return value.payload;
}
