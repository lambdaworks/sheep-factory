import { Ajv } from "ajv";
import type { Edit } from "./git.ts";

export type Stage =
  "scope" | "route" | "analysis" | "build" | "regression" | "check" | "review";
export type Task = {
  bugId?: string;
  task: string;
  acceptance: string;
  seconds: number;
};
export type Finding = { severity: "blocking" | "note"; evidence: string };
export type Artifact = {
  name: string;
  type: "svg" | "mermaid" | "png";
  description: string;
  source: string;
};
export type Results = {
  scope: {
    behavior: string;
    reproduction: string;
    files: string[];
    references?: string[];
    routes: Record<
      "rework" | "accept" | "discard",
      { to: string; reason: string }
    >;
  };
  route: { matches: boolean[]; reason: string };
  analysis: { summary: string; artifacts?: Artifact[] };
  build: { edits: Edit[]; summary: string; artifacts?: Artifact[] };
  regression: Check;
  check: Check;
  review: { summary: string; findings: Finding[] };
};
export type Check = {
  empty?: boolean;
  skipped?: boolean;
  argv: string[];
  nodeVersion: string;
  exit: number;
  log: string;
  durationMs: number;
};
export type Input = {
  executionId: string;
  stage: Stage;
  session?: { key: string; id?: string };
  attempt: number;
  adapter: "demo" | "codex" | "workers";
  runtime?: import("./harnesses.ts").Runtime;
  seconds: number;
  instructions: string;
  context: Record<string, unknown>;
  images?: string[];
  model: string;
  reasoning: string | null;
  binary?: string;
  auth?: import("./codex.ts").CodexAdapter["auth"];
  tests?: string[];
  mcp?: import("../mcp/launch.ts").StageMcp;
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
  route: object({
    matches: array({ type: "boolean" }),
    reason: { ...string, maxLength: 1024 },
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
const artifacts = (images: boolean) => ({
  ...array(
    object({
      name: { ...string, maxLength: 80 },
      type: {
        type: "string",
        enum: images ? ["svg", "mermaid", "png"] : ["svg", "mermaid"],
      },
      description: { ...string, maxLength: 300 },
      source: { ...string, maxLength: 65536 },
    }),
  ),
  maxItems: 4,
});
const references = { ...array(string), maxItems: 24 };
export function outputSchema(stage: Stage, images = false) {
  const schema = schemas[stage];
  if (stage === "scope") return object({ ...schema.properties, references });
  if (stage !== "analysis" && stage !== "build") return schema;
  return object({ ...schema.properties, artifacts: artifacts(images) });
}
function payloadSchema(stage: Stage) {
  return { ...outputSchema(stage, true), required: schemas[stage].required };
}
export const openCodeSession = /^ses_[A-Za-z0-9]{8,96}$/;
export const sessionPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const ajv = new Ajv({ ownProperties: true });
export function result<S extends Stage>(
  stage: S,
  executionId: string,
  inputDigest: string,
  value: unknown,
  session: boolean | import("../factory/harness.ts").HarnessType = false,
): Results[S] {
  const schema = object({
    executionId: { const: executionId },
    inputDigest: { const: inputDigest },
    stage: { const: stage },
    payload: payloadSchema(stage),
    ...(session
      ? {
          session: {
            type: "string",
            pattern: (session === "opencode" ? openCodeSession : sessionPattern)
              .source,
          },
        }
      : {}),
  });
  const validate = ajv.compile<{ payload: Results[S] }>(schema);
  if (!validate(value)) throw Error("Invalid stage output");
  ajv.removeSchema(schema);
  return value.payload;
}
