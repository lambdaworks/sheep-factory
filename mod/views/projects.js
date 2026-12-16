import {
  short,
  text,
  note,
  heading,
  section,
  button,
  path,
  controls,
} from "./shared.js";

export function projectList(v, body) {
  const s = v.state,
    d = s.data,
    dir = d.directory;
  if (!dir) return body.child(note("Loading projects…"));
  const locked = !controls(v) || s.loading;
  body
    .child(heading("Local projects"))
    .child(
      note(
        d.machine +
          " · " +
          dir.used +
          " of " +
          dir.limit +
          " delivery slots in use. Enable counts separately in each project.",
      ),
    );
  for (const group of dir.shared || [])
    body.child(
      section("SHARED REVIEW PATTERN")
        .child(
          text(
            group.category +
              " · " +
              group.support.length +
              " projects with at least ten defects each",
          ),
        )
        .child(
          note(
            "Investigate and approve changes independently in each project.",
          ),
        ),
    );
  for (const entry of dir.projects) {
    const current = entry.projectId === d.projectId;
    const card = section(
      current
        ? "CURRENT PROJECT"
        : entry.available
          ? "LOCAL PROJECT"
          : "CHECKOUT UNAVAILABLE",
    )
      .child(path(entry.root, v.narrow))
      .child(
        note(
          short(entry.revision) +
            (entry.counts
              ? " · " +
                entry.runs +
                " deliveries · " +
                entry.attention +
                " need attention"
              : " · Counts private"),
        ),
      );
    if (current)
      card.child(
        button(
          "project-counts",
          entry.counts ? "Hide counts" : "Show counts in Projects",
          (cx) =>
            v.submit(cx, {
              command: "counts",
              value: entry.counts ? "off" : "on",
            }),
          "",
          locked,
        ),
      );
    else if (entry.available)
      card.child(
        button(
          "project-" + entry.projectId,
          "Open project",
          (cx) => v.switchProject(cx, entry),
          "",
          locked,
        ),
      );
    else if (entry.canRebind && !d.revisions.length)
      card.child(
        button(
          "move-" + entry.projectId,
          "Rebind history to this checkout",
          (cx) => v.submit(cx, { command: "rebind", value: entry.projectId }),
          "primary",
          locked,
        ),
      );
    body.child(card);
  }

  for (const schedule of dir.schedules || []) {
    const spec = schedule.spec;
    const card = section(
      "DAILY   /   " + (schedule.enabled ? "ENABLED" : "PAUSED"),
    )
      .child(heading(schedule.id + " · " + spec.time + " " + spec.zone))
      .child(text(spec.task?.task || "Benchmark · " + spec.suite))
      .child(
        note(
          spec.adapter + " · " + short(spec.revision) + " · Next times in UTC",
        ),
      )
      .child(note(schedule.next.slice(0, 3).join("   ·   ")));
    if (spec.task)
      card.child(
        note(spec.task.seconds + "s per stage · " + spec.task.files.join(", ")),
      );
    if (spec.adapter === "codex")
      card.child(note("Enabled runs can incur model charges."));
    for (const event of schedule.recent) {
      card.child(
        note(event.utc + " UTC · " + event.status + " " + event.detail),
      );
      if (event.runId && event.status === "submitted")
        card.child(
          button("scheduled-" + event.runId, "Open run", (cx) =>
            v.navigate(cx, "Runs", event.runId),
          ),
        );
    }
    card.child(
      button(
        "toggle-" + schedule.id,
        schedule.enabled ? "Pause and clear pending" : "Enable daily schedule",
        (cx) =>
          v.submit(cx, {
            command: "schedule",
            key: schedule.id,
            operation: schedule.enabled ? "pause" : "enable",
            spec: null,
            revision: d.activeRevision,
            generation: d.generation,
          }),
        "",
        locked,
      ),
    );
    body.child(card);
  }
  for (const destination of dir.destinations || []) {
    const info = destination.snapshot;
    const card = section("REMOTE   /   CACHED · READ ONLY")
      .child(heading(destination.name + " · " + info.machine))
      .child(
        note(info.at + " · Refresh with remote status " + destination.name),
      );
    for (const run of info.runs.slice(0, 10))
      card.child(
        text(
          run.runId +
            " · " +
            run.state +
            (run.terminal ? " · " + run.terminal : ""),
        ),
      );
    body.child(card);
  }
}
