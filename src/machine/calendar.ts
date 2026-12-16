import { CommandError } from "../contract.ts";

export type Daily = { time: string; zone: string };
const day = 86400000;
export function minute(t: number) {
  return Math.floor(t / 60000) * 60000;
}

// Resolve each wall time against both offsets on a transition day. A gap
// has no match, a fold has two. The earlier UTC instant wins.
export function calendar(
  { time, zone }: Daily,
  after: number,
  through: number,
) {
  if (
    typeof time !== "string" ||
    !/^([01]\d|2[0-3]):[0-5]\d$/.test(time) ||
    typeof zone !== "string" ||
    !zone.trim()
  )
    throw new CommandError(
      "invalid",
      "Use a daily HH:MM and an IANA time zone.",
    );
  let formatter: Intl.DateTimeFormat;
  try {
    formatter = new Intl.DateTimeFormat("en-GB", {
      timeZone: zone,
      year: "numeric",
      month: "numeric",
      day: "numeric",
      hour: "numeric",
      minute: "numeric",
      hourCycle: "h23",
    });
  } catch {
    throw new CommandError("invalid", "Unknown time zone.");
  }
  function local(t: number) {
    const parts = Object.fromEntries(
      formatter!.formatToParts(t).map((p) => [p.type, Number(p.value)]),
    );
    return Date.UTC(
      parts.year!,
      parts.month! - 1,
      parts.day!,
      parts.hour!,
      parts.minute!,
    );
  }
  const result: number[] = [];
  const offset =
    Number(time.slice(0, 2)) * 3600000 + Number(time.slice(3)) * 60000;
  for (
    let wall = Math.floor(local(after) / day) * day + offset;
    wall <= through + day;
    wall += day
  ) {
    const options = new Set(
      [wall - day, wall, wall + day].map((t) => wall - (local(t) - t)),
    );
    const stamp = Math.min(...[...options].filter((t) => local(t) === wall));
    if (stamp > after && stamp <= through) result.push(stamp);
  }
  return result;
}
export const preview = (spec: Daily, now: number) =>
  calendar(spec, now, now + 8 * day)
    .slice(0, 5)
    .map((at) => new Date(at).toISOString());
