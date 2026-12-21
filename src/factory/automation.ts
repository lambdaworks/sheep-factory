// These constraints are shared with Desktop. Structural checks stay in the
// pinned schema. A reference to a shared component still needs resolution.
export type Trigger = {
  provider: string;
  event: string;
  schedule?: { name?: string; cron: string };
  filter?: Record<string, unknown>;
};

export const runOverrides = [
  "model",
  "harness",
  "runner",
  "secrets",
  "mcpServers",
  "requiredRepos",
] as const;

export function automationIssues(value: unknown) {
  const issues: { field: string; message: string }[] = [];
  if (!value || typeof value !== "object") return issues;
  const data = value as Record<string, unknown>;
  const add = (field: string, message: string) =>
    issues.push({ field, message });
  if ("stage" in data) {
    if ("worker" in data)
      add(
        "/stage",
        "Choose a worker or a stage. Remove one of the two targets.",
      );
    for (const key of runOverrides)
      if (key in data)
        add("/" + key, "Remove this override when targeting a stage.");
  }
  if ("model" in data && "harness" in data)
    add("/harness", "Choose either a model or a harness.");
  if (!Array.isArray(data.triggers) || !data.triggers.length) {
    if (!data.extends || Array.isArray(data.triggers))
      add("/triggers", "Add at least one schedule or event.");
    return issues;
  }
  const names = new Set<string>();
  for (const [i, t] of data.triggers.entries()) {
    if (!t || typeof t !== "object") continue;
    const at = "/triggers/" + i;
    for (const key of ["provider", "event"])
      if (typeof t[key] === "string" && !t[key].trim())
        add(at + "/" + key, "Enter a nonempty " + key + ".");
    if (t.provider === "schedule" && t.event === "cron_fired") {
      if (typeof t.schedule?.cron !== "string" || !t.schedule.cron.trim())
        add(
          at + "/schedule/cron",
          "Enter a UTC cron expression or descriptor.",
        );
      const name =
        typeof t.schedule?.name === "string" ? t.schedule.name.trim() : "";
      if (names.has(name))
        add(
          at + "/schedule/name",
          name
            ? "Choose a unique schedule name."
            : "Name all but one inline schedule.",
        );
      names.add(name);
    } else if ("schedule" in t)
      add(
        at + "/schedule",
        "Use schedule only with the schedule provider and cron_fired event.",
      );
    else if (t.provider === "schedule")
      add(at + "/event", "Use cron_fired for a schedule.");
  }
  return issues;
}
