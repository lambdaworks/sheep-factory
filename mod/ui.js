import { v_flex } from "gpui-base";
import { theme } from "herdr";
import { overview, canGoBack } from "./model.js";
import {
  short,
  row,
  text,
  note,
  heading,
  button,
  controls,
} from "./views/shared.js";
import { project, listing } from "./views/inbox.js";
import { blueprint } from "./views/blueprint.js";
import { intake, intakeActions } from "./views/intake.js";
import { detail, runActions } from "./views/delivery.js";
import { qualityView } from "./views/quality.js";
import { changeFooter } from "./views/change-detail.js";
import { improveView } from "./views/improve.js";
import { revisionView } from "./views/revisions.js";
import { projectList, scheduleList } from "./views/projects.js";

const groups = [
  [
    "Work",
    [
      ["Work", "Overview"],
      ["Runs", "All runs"],
      ["Schedules", "Schedules"],
    ],
  ],
  [
    "Improve",
    [
      ["Improve", "Suggestions"],
      ["Experiments", "Experiments"],
      ["Quality", "Quality"],
    ],
  ],
  [
    "Factory",
    [
      ["Blueprint", "Blueprint"],
      ["Revisions", "Revisions"],
    ],
  ],
];

function navigation(v, panel, body, work) {
  const s = v.state,
    d = s.data;
  const group = groups.find(([, items]) =>
    items.some(([page]) => page === s.page),
  );
  const tabs = row();
  for (const entry of groups) {
    const [title, items] = entry;
    const count =
      title === "Work"
        ? work.count === null
          ? "  ?"
          : work.count
            ? "  " + work.count
            : ""
        : "";
    tabs.child(
      button(
        "tab-" + title,
        title + count,
        (cx) => v.navigate(cx, items[0][0]),
        group === entry ? "primary" : "tab",
        s.pending,
      ),
    );
  }
  panel.child(
    row()
      .justify_between()
      .px(14)
      .pb(10)
      .bg(theme().chrome)
      .child(tabs)
      .child(
        note(
          (d.dirty ? "Uncommitted changes" : "Clean") +
            "  ·  " +
            (s.selected && d.detail?.runId === s.selected
              ? "Run revision " + short(d.detail.revision)
              : d.activeRevision
                ? "Active " + short(d.activeRevision)
                : "Setup required"),
        ),
      ),
  );
  if (s.page === "New run") {
    body.child(
      row()
        .child(
          button(
            "back-page",
            s.preview ? "← Edit" : "← Back",
            (cx) => v.back(cx),
            "",
            s.pending,
          ),
        )
        .child(
          heading(
            s.preview
              ? "Review " + (v.draft.daily ? "schedule" : "run")
              : "New run",
          ),
        ),
    );
  } else if (!group) {
    body.child(
      row().child(
        button("back-page", "← Back", (cx) => v.back(cx), "", s.pending),
      ),
    );
  } else if (!s.selected && !s.review && !s.proposal && !s.benchmark) {
    const links = row();
    for (const [page, title] of group[1]) {
      links.child(
        button(
          "section-" + page,
          page === "Improve" && !d.activeRevision ? "Setup" : title,
          (cx) => v.navigate(cx, page),
          page === s.page ? "selected" : "link",
          s.pending,
        ),
      );
    }
    body.child(links);
  }
}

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
  const brand = row().child(
    text("HF", t.solid_foreground, 12)
      .font_semibold()
      .bg(t.solid)
      .p(7)
      .rounded(7),
  );
  if (!v.narrow || !s.confirmed) brand.child(heading("Herdr Factory"));
  if (d && s.confirmed && !s.picker) {
    const name = d.root.split("/").pop();
    const max = v.narrow ? 14 : 32;
    const projectName = name.length > max ? name.slice(0, max - 1) + "…" : name;
    brand.child(
      button(
        "project-picker",
        projectName + (v.narrow ? "  ▾" : "  ·  This Mac  ▾  ⌘K"),
        (cx) => v.navigate(cx, "Projects"),
        "",
        s.pending,
      ).track_focus(v.pickerFocus),
    );
  }
  bar.child(brand);
  const onSetup =
    !d?.activeRevision && ["Improve", "Blueprint"].includes(s.page);
  if (s.picker) {
    bar.child(
      note(s.picker.remote ? "Cached · Read only" : "Projects and machines"),
    );
  } else if (d && s.confirmed && s.page !== "New run" && !onSetup) {
    bar.child(
      button(
        "new-run",
        d.activeRevision ? "+ New run" : "Set up factory",
        (cx) =>
          v.navigate(
            cx,
            d.activeRevision
              ? "New run"
              : d.revisions.length
                ? "Blueprint"
                : "Improve",
          ),
        "primary",
        s.pending || !s.online,
      ),
    );
  }
  panel.child(bar);
  const body = v_flex()
    .id(
      "factory-" +
        ((s.picker && (s.picker.remote || "projects")) ||
          (s.selected &&
            [s.selected, v.run.key, v.run.tab, v.run.raw].join("-")) ||
          (s.page === "Blueprint" &&
            [
              "blueprint",
              d?.graph?.revision,
              s.stageIndex,
              s.source?.path,
            ].join("-")) ||
          (s.preview && "review-run") ||
          (s.page === "New run" && s.notice && "intake-issue") ||
          s.benchmark ||
          s.comparison ||
          s.proposal ||
          (s.page === "Improve" && s.setup) ||
          s.page),
    )
    .flex_1()
    .min_h(0)
    .min_w(0)
    .gap(13)
    .px(v.narrow ? 12 : 18)
    .py(14)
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
  if (s.notice && !s.picker?.remote) body.child(text(s.notice, t.blocked));
  if (s.picker) {
    projectList(v, body);
    return panel.child(body).child(
      row()
        .justify_between()
        .px(15)
        .py(9)
        .bg(t.chrome)
        .child(
          note(
            s.picker.remote
              ? "Read only · Last known state"
              : "⌘K   Projects    ·    Esc   Back",
          ),
        )
        .child(
          button(
            "reload-projects",
            s.loading
              ? "Updating…"
              : s.picker.remote
                ? "Reload cache"
                : "Reload list",
            (cx) => {
              if (!v.sync(cx)) v.refresh(cx);
            },
            "tab",
            s.loading || s.pending,
          ),
        ),
    );
  }
  if (!s.confirmed && s.previous)
    body.child(
      row().child(
        button("cancel-switch", "← Previous project", (cx) => v.back(cx)),
      ),
    );
  if (d && !s.confirmed) project(v, body);
  if (d && s.confirmed) {
    const work = overview(d);
    navigation(v, panel, body, work);
    if (s.selected) {
      if (d.detail?.runId === s.selected) detail(v, body, d.detail);
      else body.child(note("Loading run…"));
    } else if (s.page === "Schedules") scheduleList(v, body);
    else if (s.page === "Revisions") {
      if (d.history)
        revisionView(v, body, d.history, !controls(v) || s.loading);
      else body.child(note("Loading revision history…"));
    } else if (s.page === "Blueprint") blueprint(v, body);
    else if (s.page === "Quality") qualityView(v, body);
    else if (s.review || s.page === "Improve" || s.page === "Experiments")
      improveView(v, body);
    else if (s.page === "New run") intake(v, body);
    else listing(v, body, work);
  }
  if (!d && s.loading) body.child(note("Reading the active checkout…"));
  if (d && s.confirmed && s.selected && d.detail?.runId === s.selected)
    return panel.child(body).child(runActions(v, d.detail));
  if (d && s.confirmed && !s.selected && (s.proposal || s.benchmark)) {
    const footer = changeFooter(v);
    if (footer) return panel.child(body).child(footer);
  }
  if (d && s.confirmed && s.page === "New run" && v.draft)
    return panel.child(body).child(intakeActions(v));
  panel.child(body);
  if (s.keys)
    panel.child(
      note(
        "⌘K  Projects    ⌥⌘1  Work    ⌥⌘2  Improve    ⌥⌘3  Factory    ⇧⌘N  New run    ⌥⌘B  Back    ⌘R  Refresh",
      )
        .px(15)
        .py(8),
    );
  return panel.child(
    row()
      .justify_between()
      .px(15)
      .py(9)
      .bg(t.chrome)
      .child(
        note(
          s.pending
            ? "Saving…"
            : s.loading
              ? "Updating…"
              : !s.online
                ? "Offline"
                : "Synced " + d.refreshed.slice(11, 19) + " UTC",
        ),
      )
      .child(
        row()
          .child(note(canGoBack(s) ? "Esc  Back" : ""))
          .child(
            button(
              "shortcuts",
              "Keys",
              (cx) => {
                s.keys = !s.keys;
                cx.notify();
              },
              "tab",
            ),
          )
          .child(
            button(
              "refresh",
              "Refresh  ⌘R",
              (cx) => {
                if (!v.sync(cx)) v.refresh(cx);
              },
              "tab",
              s.pending,
            ),
          ),
      ),
  );
}
