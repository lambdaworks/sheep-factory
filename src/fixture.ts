import { readFileSync, writeFileSync } from "node:fs";
import { setTimeout } from "node:timers/promises";
import { hash } from "./digest.ts";

const input = readFileSync("input.json");
const { executionId, delayMs } = JSON.parse(input.toString("utf8"));
await setTimeout(delayMs);
const result = {
  type: "fixture",
  executionId,
  inputDigest: hash(input),
  payload: "ready",
};
writeFileSync("result.json", JSON.stringify(result), {
  flag: "wx",
  mode: 0o600,
  flush: true,
});
