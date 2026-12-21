import { test } from "node:test";
import assert from "node:assert/strict";
import { eventIssue, matchEvent, eventExample } from "./event-match.ts";
import { execFileSync } from "node:child_process";

test("custom events require exact names and every own, typed field", () => {
  const trigger = {
    provider: "custom",
    event: "deployment.failed",
    filter: { team: "infra", count: 2, verified: false, tag: null },
  };
  const match = (value: object) =>
    matchEvent(trigger, trigger.event, { ...value }).matched;
  assert.ok(match({ ...trigger.filter, extra: 1 }));
  assert.ok(!match({ ...trigger.filter, count: "2" }));
  assert.ok(!match({ team: "infra", count: 2, verified: false }));
  assert.ok(
    !matchEvent(
      { ...trigger, provider: "github" },
      trigger.event,
      trigger.filter,
    ).matched,
  );
  assert.ok(!matchEvent(trigger, "Deployment.failed", trigger.filter).matched);
  assert.ok(
    matchEvent({ ...trigger, filter: undefined }, trigger.event, {}).matched,
  );
  assert.ok(
    !matchEvent(
      { ...trigger, filter: { team: { in: ["infra"] } } },
      trigger.event,
      trigger.filter,
    ).matched,
  );
  assert.ok(eventIssue({ ...trigger, filter: { count: [2] } }));
  assert.ok(
    !matchEvent({ ...trigger, filter: { toString: "x" } }, trigger.event, {})
      .matched,
  );
});
test("the copied dry run quotes shell metacharacters as data", () => {
  const event = "deploy.'$(echo changed)",
    filter = { branch: "a'b $HOME `date`" };
  const script =
    'cli=path; node() { printf "%s\\n" "$@"; cat; }; ' +
    eventExample(event, filter);
  assert.deepEqual(
    execFileSync("/bin/sh", ["-c", script], { encoding: "utf8" })
      .trim()
      .split("\n"),
    [
      "path",
      "event",
      "emit",
      event,
      "--id",
      "sample-1",
      "--dry-run",
      JSON.stringify(filter),
    ],
  );
});
