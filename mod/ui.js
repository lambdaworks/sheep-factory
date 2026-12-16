import { v_flex } from "gpui-base";
import { theme } from "herdr";
import { inbox } from "./model.js";
import {
  short,
  row,
  stack,
  text,
  note,
  heading,
  button,
  path,
} from "./views/shared.js";
import { project, listing } from "./views/inbox.js";
import { blueprint } from "./views/blueprint.js";
import { intake } from "./views/intake.js";
import { detail } from "./views/delivery.js";
import { qualityView } from "./views/quality.js";
import { improveView } from "./views/improve.js";
import { projectList } from "./views/projects.js";

export function renderPanel(v, cx) {
  const t = theme(),
    s = v.state,
    d = s.data;
  const panel = v_flex()
    .id("factory-panel")
    .size_full()
    .min_w(0)
    .bg(t.surface)
    .text_color(t.foreground)
    .track_focus(v.rootFocus)
    .on_size_change((size, cx) => {
      const narrow = size.width < 520;
      if (v.narrow !== narrow) {
        v.narrow = narrow;
        cx.notify();
      }
    })
    .on_key_down((e, cx) => v.keyboard(cx, e.keystroke));
  const bar = row().p(14).bg(t.chrome).justify_between();
  bar.child(
    row()
      .child(
        text("HF", t.solid_foreground, 12)
          .font_semibold()
          .bg(t.solid)
          .p(7)
          .rounded(7),
      )
      .child(heading("Herdr Factory")),
  );
  bar.child(
    row()
      .child(
        note(
          s.pending
            ? "Saving…"
            : s.loading
              ? "Updating…"
              : s.online
                ? "Synced"
                : "Offline",
        ),
      )
      .child(
        button(
          "refresh",
          "Refresh",
          (cx) => {
            if (!v.sync(cx)) v.refresh(cx);
          },
          "",
          s.pending,
        ),
      ),
  );
  panel.child(bar);
  const body = v_flex()
    .id(
      "factory-" + (s.selected || (s.page === "Improve" && s.setup) || s.page),
    )
    .flex_1()
    .min_h(0)
    .min_w(0)
    .gap(13)
    .p(v.narrow ? 12 : 20)
    .overflow_y_scrollbar();
  if (!s.location.cwd)
    body
      .child(
        heading(s.location.remote ? "Local projects only" : "Open a project"),
      )
      .child(
        note(
          "Choose a local Herdr space with a Git checkout and at least one commit.",
        ),
      );
  if (s.error)
    body
      .child(text(s.error, t.blocked))
      .child(
        note(
          d
            ? "Last refresh " +
                d.refreshed +
                " · Writes disabled until reconnect."
            : "Refresh to reconnect.",
        ),
      );
  if (s.notice) body.child(text(s.notice, t.blocked));
  if (d && !s.confirmed) project(v, body);
  if (d && s.confirmed) {
    const meta = stack()
      .px(15)
      .py(10)
      .bg(t.chrome)
      .child(path(d.root, v.narrow))
      .child(
        note(
          [
            d.machine,
            d.dirty ? "Uncommitted changes" : "Clean",
            short(d.activeRevision),
          ].join("   ·   "),
        ),
      );
    const tabs = row();
    for (const page of [
      "Projects",
      "Inbox",
      "Runs",
      "Blueprint",
      "Quality",
      "Improve",
      "New run",
    ]) {
      const title =
        page === "Inbox"
          ? "Inbox  " + inbox(d.runs).length
          : page === "New run"
            ? "+ New run"
            : page;
      tabs.child(
        button(
          "tab-" + page,
          title,
          (cx) => v.navigate(cx, page),
          page === s.page ? "selected" : page === "New run" ? "primary" : "",
          s.pending || (page === "New run" && !d.activeRevision),
        ),
      );
    }
    panel.child(meta.child(tabs));
    if (s.selected) {
      if (d.detail?.runId === s.selected) detail(v, body, d.detail);
      else body.child(note("Loading run…"));
    } else if (s.page === "Projects") projectList(v, body);
    else if (s.page === "Blueprint") blueprint(v, body);
    else if (s.page === "Quality") qualityView(v, body);
    else if (s.page === "Improve") improveView(v, body);
    else if (s.page === "New run") intake(v, body);
    else listing(v, body, cx);
  }
  if (!d && s.loading) body.child(note("Reading the active checkout…"));
  return panel.child(body).child(
    row()
      .justify_between()
      .px(15)
      .py(9)
      .bg(t.chrome)
      .child(
        note(
          d
            ? "Updated " + d.refreshed.slice(11, 19) + " UTC"
            : "Local delivery",
        ),
      )
      .child(note("⌘R  Refresh     ⌘[  Back")),
  );
}
