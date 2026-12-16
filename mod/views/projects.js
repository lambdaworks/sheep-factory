import { theme } from "herdr";
import { cli } from "../config.js";
import { label } from "../model.js";
import {
  cacheAge,
  matches,
  destinationKey,
  projectKey,
} from "./project-model.js";
import {
  short,
  row,
  stack,
  text,
  note,
  heading,
  section,
  button,
  path,
  controls,
  field,
} from "./shared.js";

function remoteView(v, body, entry, now) {
  if (!entry)
    return body
      .child(heading("Destination unavailable"))
      .child(
        note(
          "Enrollment changed. Return to Projects and select the destination again.",
        ),
      );
  const info = entry.snapshot;
  body.child(heading(entry.name + " · " + info.machine));
  body.child(
    section("CACHED   /   READ ONLY")
      .child(
        text("Last known state · " + cacheAge(info.at, now)).font_semibold(),
      )
      .child(
        note(
          info.at +
            " · Revision " +
            short(info.revision) +
            " · Base " +
            short(info.base),
        ),
      )
      .child(
        note(
          "Review and control these runs on " +
            info.machine +
            ". Terminal addresses belong to that machine.",
        ),
      )
      .child(
        note(
          "Run this in a local terminal to update the cache. This view updates automatically.",
        ),
      )
      .child(
        path(
          "node '" +
            cli.replaceAll("'", "'\\''") +
            "' remote status " +
            entry.name,
          v.narrow,
        ),
      ),
  );
  body.child(heading("Recorded runs · " + info.runs.length));
  if (!info.runs.length)
    body.child(note("No runs were recorded in this snapshot."));
  for (const r of info.runs) {
    body.child(
      row()
        .justify_between()
        .child(text(r.runId))
        .child(
          note(
            [label(r.state), r.updated, r.terminal].filter(Boolean).join(" · "),
          ),
        ),
    );
  }
}

export function projectList(v, body) {
  const s = v.state,
    d = s.picker.data,
    dir = d?.directory;
  const remote = s.picker.remote;
  body.child(
    row()
      .child(
        button(
          "back-projects",
          remote ? "← Projects" : "← Back",
          (cx) => v.back(cx),
          "",
          s.pending,
        ),
      )
      .child(heading(remote ? "Remote snapshot" : "Switch project")),
  );
  if (!dir)
    return body.child(
      note(
        s.online && !s.error
          ? "Loading projects…"
          : "Retrying the local directory automatically.",
      ),
    );
  if (remote)
    return remoteView(
      v,
      body,
      dir.destinations.find((e) => destinationKey(e) === remote),
      d.refreshed,
    );
  const locked = !controls(v) || s.loading;
  const query = v.search.value();
  const { local, remote: destinations } = matches(
    dir,
    query,
    d.projectId,
    v.visited,
  );
  body.child(field("Search · Enter opens a single match", v.search));
  if (!local.length && !destinations.length)
    body.child(note("No matching projects or machines."));
  if (local.length) {
    body.child(
      row()
        .justify_between()
        .child(heading("This Mac"))
        .child(
          note(
            d.machine +
              " · " +
              dir.used +
              " of " +
              dir.limit +
              " delivery slots in use",
          ),
        ),
    );
  }
  for (const entry of local) {
    const current = entry.projectId === d.projectId;
    const details = entry.counts
      ? entry.runs + " deliveries · " + entry.attention + " need attention"
      : "Counts private";
    const title = entry.root.split("/").pop();
    const saved = v.visited.get(projectKey(entry));
    const status = current
      ? "Current"
      : !entry.available
        ? "Unavailable"
        : saved
          ? "Return to " +
            (saved.selected
              ? "run"
              : saved.page === "Blueprint"
                ? "Factory"
                : saved.page)
          : "Local";
    const info = stack()
      .gap(4)
      .flex_1()
      .child(text(title).font_semibold())
      .child(note(status + " · " + short(entry.revision) + " · " + details));
    const line = row().justify_between().child(info);
    if (current)
      line.child(
        button(
          "project-counts",
          entry.counts ? "Hide counts" : "Share counts",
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
      line.child(
        button(
          "project-" + entry.projectId,
          "Open",
          (cx) => v.switchProject(cx, entry),
          "",
          locked,
        ),
      );
    else if (entry.canRebind && !d.revisions.length)
      line.child(
        button(
          "move-" + entry.projectId,
          "Rebind history to this checkout",
          (cx) => v.submit(cx, { command: "rebind", value: entry.projectId }),
          "primary",
          locked,
        ),
      );
    body.child(
      stack()
        .p(12)
        .rounded(8)
        .bg(theme().background)
        .child(line)
        .child(path(entry.root, v.narrow)),
    );
  }
  if (destinations.length)
    body
      .child(heading("Remote · Cached snapshots"))
      .child(
        note(
          "Read only. The panel checks the local cache without contacting another machine.",
        ),
      );
  for (const dest of destinations) {
    const info = dest.snapshot;
    body.child(
      row()
        .justify_between()
        .child(
          stack()
            .gap(4)
            .flex_1()
            .child(text(dest.name + " · " + info.machine).font_semibold())
            .child(
              note(
                cacheAge(info.at, d.refreshed) +
                  " · " +
                  info.runs.length +
                  (info.runs.length === 1 ? " recorded run" : " recorded runs"),
              ),
            ),
        )
        .child(
          button(
            "remote-" + dest.name,
            "View snapshot",
            (cx) => v.showRemote(cx, dest),
            "",
            s.pending,
          ),
        ),
    );
  }
  if (!query.trim())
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
}

export function scheduleList(v, body) {
  const s = v.state,
    d = s.data,
    dir = d.directory;
  if (!dir) return body.child(note("Loading schedules…"));
  const locked = !controls(v) || s.loading;
  const enabled = dir.schedules.filter((r) => r.enabled).length;
  body
    .child(heading("Daily schedules"))
    .child(
      note(
        dir.schedules.length
          ? enabled +
              " enabled · " +
              (dir.schedules.length - enabled) +
              " paused"
          : "Use New run to save a paused daily schedule. You can review upcoming times here before enabling it.",
      ),
    );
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
            v.navigate(cx, "Schedules", event.runId),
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
}
