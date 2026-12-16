import { theme } from "herdr";
import { active, elapsed, label } from "../model.js";
import {
  short,
  stack,
  row,
  text,
  note,
  heading,
  section,
  button,
  badge,
  path,
} from "./shared.js";

export function project(v, body) {
  const s = v.state,
    d = s.data;
  const card = section("LOCAL PROJECT")
    .child(heading(d.root.split("/").pop()))
    .child(path(d.root, v.narrow))
    .child(
      note(
        [
          d.machine,
          short(d.base),
          d.dirty ? "Uncommitted changes" : "Clean checkout",
        ].join("   ·   "),
      ),
    )
    .child(
      text(
        d.activeRevision
          ? d.graph?.name + "   ·   " + short(d.activeRevision)
          : "No active revision",
      ),
    );
  const c = row().child(
    button(
      "confirm",
      "Use this project",
      (cx) => v.confirmProject(cx),
      "primary",
      !s.online || s.pending || s.loading,
    ).track_focus(v.confirmFocus),
  );
  card
    .child(
      note(
        "Only committed files enter a delivery. New work stays in a separate Git worktree.",
      ),
    )
    .child(c);
  body.child(card);
}
function item(title, meta, action) {
  const t = theme();
  return row()
    .flex_none()
    .justify_between()
    .px(14)
    .py(11)
    .rounded(8)
    .bg(t.background)
    .border_1()
    .border_color(t.border)
    .child(
      stack().flex_1().gap(5).child(text(title).font_semibold()).child(meta),
    )
    .child(action);
}

function runRow(v, r) {
  const s = v.state;
  const meta = [
    ...(r.state === "await_owner" ? [] : [label(r.stage)]),
    "Attempt " + r.attempt,
    elapsed(r, s.data.refreshed),
  ].join("  ·  ");
  const live = active(r) && !["inspection", "exhausted"].includes(r.state);
  const title =
    r.state === "await_owner" ? "Review patch" : live ? "View live" : "Inspect";
  const action = button(
    "open-" + r.runId,
    title,
    (cx) => v.navigate(cx, s.page, r.runId),
    r.state === "await_owner" ? "primary" : "",
    s.pending,
  );
  const details = stack()
    .gap(4)
    .child(row().child(badge(r.state)).child(note(meta)));
  if (s.page === "Runs") {
    details.child(note(r.runId + "  ·  " + short(r.revision)));
    if (r.branch) details.child(path(r.branch, v.narrow));
  }
  return item(r.title, details, action.track_focus(v.rowFocus.get(r.runId)));
}

export function listing(v, body, work) {
  const s = v.state,
    d = s.data;
  if (s.page === "Runs") {
    body.child(heading("All runs  ·  " + d.runs.length));
    if (!d.runs.length)
      body.child(note("Your first delivery will appear here."));
    for (const r of d.runs) body.child(runRow(v, r));
    return;
  }
  body.child(
    heading("Needs you" + (work.count === null ? "" : "  ·  " + work.count)),
  );
  if (work.count === null)
    body.child(
      text(
        "Factory reviews unavailable. Refresh to check for pending changes.",
        theme().blocked,
      ),
    );
  else if (!work.count)
    body.child(
      note(
        d.runs.length
          ? "All caught up. No pending reviews or inspections."
          : d.activeRevision
            ? "Start your first delivery with New run. Reviews will appear here."
            : "Set up a factory to start your first delivery.",
      ),
    );
  for (const r of work.decisions) body.child(runRow(v, r));
  for (const change of work.changes) {
    const action = button(
      "review-" + change.comparison,
      "Review change",
      (cx) => v.openChange(cx, change),
      "",
      s.pending,
    );
    body.child(
      item(
        change.title,
        note(
          (change.kind === "threshold"
            ? "Shadow threshold"
            : "Builder instructions") + "  ·  For future runs",
        ),
        action.track_focus(v.rowFocus.get(change.comparison)),
      ),
    );
  }
  if (work.running.length) {
    body.child(heading("In progress"));
    for (const r of work.running) body.child(runRow(v, r));
  }
  if (work.recent.length) {
    body.child(heading("Recent runs"));
    for (const r of work.recent) body.child(runRow(v, r));
  }
  const counts = d.scheduleCounts;
  if (counts?.total)
    body.child(
      item(
        "Daily schedules",
        note(
          counts.enabled +
            " enabled  ·  " +
            (counts.total - counts.enabled) +
            " paused",
        ),
        button(
          "manage-schedules",
          "Manage",
          (cx) => v.navigate(cx, "Schedules"),
          "",
          s.pending,
        ),
      ),
    );
}
