import assert from "node:assert/strict";
import { test } from "node:test";
import { timeoutMessage } from "./engine.ts";
import type { Run } from "./records.ts";

const run = (seconds: number, stage: string, visits: Run["visits"] = []) =>
  ({ stage, cursor: "draft", task: { seconds }, visits }) as unknown as Run;

test("a stage timeout names the worker and the limit", () => {
  const visits = [
    { name: "brief", worker: "strategist" },
    { name: "draft", worker: "writer" },
  ] as Run["visits"];
  assert.equal(
    timeoutMessage(run(90, "build", visits)),
    "The writer stopped after its 90-second limit without returning a patch.",
  );
  assert.equal(
    timeoutMessage(run(600, "review")),
    "The review stopped after its 10-minute limit without finishing.",
  );
});
