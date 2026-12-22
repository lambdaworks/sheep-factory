import type { Trigger } from "../factory/automation.ts";
import { githubIssue } from "../factory/github-events.ts";

export type Payload = Record<string, unknown>;

export function payloadObject(value: unknown): value is Payload {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

export function eventIssue(trigger: Trigger) {
  if (!trigger.event.trim() || /[\r\n\0]/.test(trigger.event))
    return "Use a single-line event name.";
  for (const [field, expected] of Object.entries(trigger.filter ?? {})) {
    if (
      !field.trim() ||
      (expected !== null &&
        !["boolean", "string", "number"].includes(typeof expected)) ||
      (typeof expected === "number" &&
        (!Number.isFinite(expected) ||
          (Number.isInteger(expected) && !Number.isSafeInteger(expected))))
    )
      return "Use named fields with exact string, boolean, safe numeric or null values.";
  }
  if (trigger.provider === "github")
    return githubIssue(trigger.event, trigger.filter ?? {});
}

export function matchEvent(
  trigger: Trigger,
  event: string,
  payload: Payload,
  provider = "custom",
) {
  const issue = eventIssue(trigger);
  const fields = Object.entries(trigger.filter ?? {}).map(
    ([key, expected]) => ({
      key,
      matched: Object.hasOwn(payload, key) && payload[key] === expected,
    }),
  );
  return {
    matched:
      !issue &&
      trigger.provider === provider &&
      trigger.event === event &&
      fields.every((f) => f.matched),
    fields,
    issue,
  };
}

export function eventExample(event: string, filter: Payload) {
  const quote = (value: string) => "'" + value.replaceAll("'", "'\\''") + "'";
  return [
    "printf '%s\\n' " + quote(JSON.stringify(filter)) + " |",
    '  node "$cli" event emit ' + quote(event) + " --id sample-1 --dry-run",
  ].join("\n");
}
