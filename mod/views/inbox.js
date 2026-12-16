import { inbox, elapsed, label } from "../model.js";
import {
  short,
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
      !s.online || s.pending,
    ),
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
export function listing(v, body, cx) {
  const s = v.state,
    d = s.data,
    isInbox = s.page === "Inbox",
    items = isInbox ? inbox(d.runs) : d.runs;
  body.child(heading(isInbox ? "Waiting for you" : "Delivery history"));
  if (!items.length) {
    body.child(
      section(isInbox ? "INBOX CLEAR" : "NO RUNS YET")
        .child(
          text(
            isInbox
              ? "Patches and inspection requests will appear here."
              : "Start a bounded task to see its progress here.",
          ),
        )
        .child(
          note(
            d.activeRevision
              ? "Open New run to review the launch settings."
              : "Select a factory revision in Blueprint first.",
          ),
        ),
    );
  }
  for (const r of items) {
    const meta = [
      label(r.stage),
      "Attempt " + r.attempt,
      elapsed(r, d.refreshed),
      short(r.revision),
    ].join("   ·   ");
    const card = section(r.runId)
      .child(text(r.title).font_semibold())
      .child(note(meta));
    if (r.branch) card.child(path(r.branch, v.narrow));
    const open = button(
      "open-" + r.runId,
      r.state === "await_owner" ? "Review patch" : "Inspect",
      (cx) => v.navigate(cx, s.page, r.runId),
      r.state === "await_owner" ? "primary" : "",
      s.pending,
    );
    card.child(
      row()
        .justify_between()
        .child(badge(r.state))
        .child(open.track_focus(v.rowFocus.get(r.runId))),
    );
    body.child(card);
  }
}
