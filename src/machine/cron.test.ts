import { test } from "node:test";
import assert from "node:assert/strict";
import { cronTimes, cronPreview } from "./cron.ts";

test("cron uses exclusive UTC minutes across a clock change, month boundaries and leap years", () => {
  const start = Date.parse("2026-03-06T08:00Z");
  assert.deepEqual(cronPreview("0 8 * * 1-5", start).next.slice(0, 2), [
    "2026-03-09T08:00:00.000Z",
    "2026-03-10T08:00:00.000Z",
  ]);
  assert.equal(
    cronPreview("@monthly", start).next[0],
    "2026-04-01T00:00:00.000Z",
  );
  assert.equal(
    cronPreview("0 8 31 * *", Date.parse("2026-03-31T08:00Z")).next[0],
    "2026-05-31T08:00:00.000Z",
  );
  assert.equal(
    cronPreview("0 0 29 2 *", start).next[0],
    "2028-02-29T00:00:00.000Z",
  );
  assert.deepEqual(
    cronTimes("*/15 8,10 * * 5", start, start + 3600000, 10),
    [15, 30, 45].map((m) => start + m * 60000),
  );
  assert.equal(
    cronPreview("0 0 1 * 7", start).next[0],
    "2026-03-08T00:00:00.000Z",
  );
  for (const raw of [
    "@reboot",
    "0 0 31 2 *",
    "0 * * *",
    "60 * * * *",
    "*/0 * * * *",
    "1 * * * MON",
    "0 24 * * *",
    "* * * * 5-1",
  ])
    assert.ok(cronPreview(raw, start).issue, raw);
});
