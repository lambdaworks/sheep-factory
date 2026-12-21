// Keep this evaluator independent of Node so Desktop previews and ticks agree.
const aliases = new Map([
  ["@hourly", "0 * * * *"],
  ["@daily", "0 0 * * *"],
  ["@midnight", "0 0 * * *"],
  ["@weekly", "0 0 * * 0"],
  ["@monthly", "0 0 1 * *"],
  ["@yearly", "0 0 1 1 *"],
  ["@annually", "0 0 1 1 *"],
]);

function field(value: string, low: number, high: number) {
  const result = new Set<number>();
  for (const part of value.split(",")) {
    const match = /^(\*|\d{1,2})(?:-(\d{1,2}))?(?:\/(\d{1,2}))?$/.exec(part);
    if (!match)
      throw Error("Use numbers, lists, ranges or steps in UTC cron fields.");
    const [, first, last, step] = match;
    const start = first === "*" ? low : Number(first);
    const end = first === "*" || (step && !last) ? high : Number(last ?? first);
    const stride = Number(step ?? 1);
    if (
      (first === "*" && last) ||
      start < low ||
      end > high ||
      start > end ||
      !stride
    )
      throw Error("Check the UTC cron range and use a positive step.");
    for (let i = start; i <= end; i += stride) result.add(i);
  }
  return [...result].sort((a, b) => a - b);
}

const day = 86400000;
export function cronTimes(
  expression: string,
  after: number,
  through: number,
  limit: number,
) {
  const raw = expression.trim();
  const fields = (aliases.get(raw) ?? raw).split(/\s+/);
  if (fields.length !== 5 || raw.length > 512)
    throw Error(
      "Use five numeric UTC fields or a supported descriptor such as @daily.",
    );
  const minutes = field(fields[0]!, 0, 59),
    hours = field(fields[1]!, 0, 23),
    dates = field(fields[2]!, 1, 31),
    months = field(fields[3]!, 1, 12),
    days = field(fields[4]!, 0, 7).map((n) => n % 7);
  const either = !fields[2]!.startsWith("*") && !fields[4]!.startsWith("*");
  const result: number[] = [];
  for (
    let start = Math.floor(after / day) * day;
    start <= through;
    start += day
  ) {
    const date = new Date(start);
    if (!months.includes(date.getUTCMonth() + 1)) continue;
    const dom = dates.includes(date.getUTCDate()),
      dow = days.includes(date.getUTCDay());
    if (!(either ? dom || dow : dom && dow)) continue;
    for (const h of hours)
      for (const m of minutes) {
        const instant = start + (h * 60 + m) * 60000;
        if (instant > through) return result;
        if (instant > after) result.push(instant);
        if (result.length >= limit) return result;
      }
  }
  return result;
}

export function cronPreview(cron: string, now: number) {
  try {
    // Include five leap days even across a non-leap century.
    const next = cronTimes(cron, now, now + day * 366 * 28, 5).map((t) =>
      new Date(t).toISOString(),
    );
    if (!next.length)
      throw Error("This schedule has no matching UTC date within 28 years.");
    return { next };
  } catch (error) {
    return { next: [], issue: (error as Error).message };
  }
}
