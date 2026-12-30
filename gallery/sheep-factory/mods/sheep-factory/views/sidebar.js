import { artifactOrigin, openArtifact } from "./artifacts.js";
import { showingConflict } from "./factory-model.js";
import { theme } from "herdr";
import {
  badge,
  queuedBadge,
  button,
  row,
  stack,
  text,
  note,
  short,
  projectMark,
} from "./shared.js";
import { icon, title, viewSwitch } from "./workflow-ui.js";
import { sectionOf, factoryDestination } from "./factory-navigation.js";
import { qualityControls, qualitySelection } from "./quality.js";
import { changeTitle } from "./change-model.js";
import { overview } from "../model.js";
import { mcpAttention } from "./mcp.js";

const groups = [
  [
    "Work",
    [
      ["Work", "Inbox", "inbox"],
      ["Runs", "Runs", "runs"],
      ["Schedules", "Schedules", "calendar"],
    ],
  ],
  [
    "Factory",
    [
      ["Workflow", "Workflow", "visual"],
      ["Workers", "Workers", "worker"],
      ["Skills", "Skills", "skills"],
      ["MCP servers", "MCP servers", "plug"],
      ["Automations", "Automations", "zap"],
      ["Settings", "Settings", "settings"],
      ["Revisions", "History", "history"],
    ],
  ],
  [
    "Improve",
    [
      ["Improve", "Suggestions", "idea"],
      ["Experiments", "Experiments", "flask"],
      ["Quality", "Quality", "quality"],
    ],
  ],
];
function current(v) {
  const s = v.state;
  if (s.selected) return "Runs";
  if (s.page === "Blueprint") return s.revision ? "Revisions" : sectionOf(v);
  return s.page;
}
export function shellLayout(v, enabled) {
  const width = v.panelWidth ?? 820;
  const compact = v.narrow || width < 768;
  const rail = !!(compact || v.state.collapsed);
  const inset = !enabled || v.narrow ? 0 : rail ? 54 : 188;
  return { rail, compact, inset, workspace: width - inset };
}

export function toggleSidebar(v, cx) {
  const s = v.state;
  const k = shellLayout(v, true).compact ? "drawer" : "collapsed";
  s[k] = !s[k];
  s.menu = null;
  s.modelPicker = null;
  if (v.factoryEdit?.visual) v.factoryEdit.visual.menu = false;
  if (s.drawer) v.rootFocus?.focus();
  cx.notify();
}

function newSchedule(v) {
  const s = v.state;
  return button(
    "new-schedule",
    "+ New schedule",
    (cx) => v.openSchedule(cx),
    "",
    s.pending || !s.online || !s.data.activeRevision,
  );
}
function firstRun(s) {
  return (
    s.page === "Work" &&
    !s.selected &&
    s.data?.activeRevision &&
    !s.data.runs.length &&
    !s.data.scheduleCounts?.total
  );
}
function newRun(v, id, rail = false) {
  const s = v.state,
    ready = s.data.activeRevision;
  const secondary = firstRun(s);
  const ink = secondary ? theme().foreground : theme().solid_foreground;
  const caption = ready ? "New run" : "Set up factory";
  const label = row()
    .gap(6)
    .flex_nowrap()
    .child(icon("plus", ink, 14));
  if (!rail) label.child(text(caption, ink, 13).font_medium());
  return button(
    id,
    label,
    (cx) => {
      s.drawer = false;
      v.navigate(cx, ready ? "New run" : "Setup");
    },
    secondary ? "" : "primary",
    s.pending ||
      !s.online ||
      s.page === "New run" ||
      !!(
        s.editing &&
        (v.factoryEdit?.visual?.preview ||
          v.factoryEdit?.visual?.pane === "delete")
      ),
  )
    .h(33)
    .px(rail ? 4 : 12)
    .accessibility_label(caption)
    .tooltip(caption + "  ⇧⌘N");
}

export function sidebar(v, rail, drawerWidth) {
  const s = v.state,
    d = s.data,
    t = theme(),
    work = overview(d);
  const selected = current(v);
  const blocked =
    s.pending ||
    !!(
      s.editing &&
      (v.factoryEdit?.visual?.preview ||
        v.factoryEdit?.visual?.pane === "delete")
    );
  const bar = stack()
    .w(drawerWidth ?? (rail ? 54 : 188))
    .h_full()
    .bg(t.chrome)
    .gap(0)
    .pb(10)
    .px(rail ? 8 : 10)
    .border_r_1()
    .border_color(t.border);
  const name = d.root.split("/").pop();
  const project = row().gap(8).flex_nowrap().child(projectMark());
  if (!rail)
    project
      .flex_1()
      .child(
        stack()
          .gap(1)
          .flex_1()
          .child(text(name).font_semibold().truncate())
          .child(note("This Mac").truncate()),
      )
      .child(icon("switch", t.muted, 15));
  const go = (cx, page) => {
    s.drawer = false;
    v.navigate(cx, page);
  };
  bar.child(
    button(
      "project-picker",
      project,
      (cx) => go(cx, "Projects"),
      "tab",
      blocked,
    )
      .px(rail ? 0 : 6)
      .h(64)
      .w_full()
      .track_focus(v.pickerFocus)
      .accessibility_label(name + " · Machines")
      .tooltip(
        d.root +
          (d.worktree ? " · Opened from worktree " + d.worktree : "") +
          " · " +
          (d.dirty ? "Uncommitted changes" : "Clean") +
          " · " +
          short(d.activeRevision),
      ),
  );
  bar.child(newRun(v, "new-run", rail).w_full());
  const nav = stack()
    .gap(0)
    .id("destinations")
    .flex_1()
    .min_h(0)
    .overflow_y_scrollbar();
  function dest(page, label, symbol, local = false) {
    const active = s.picker?.machines ? page === "Machines" : selected === page;
    const item = row()
      .gap(10)
      .flex_nowrap()
      .child(icon(symbol, active ? t.accent : t.muted, 16));
    if (!rail)
      item.flex_1().child(
        text(label, active ? t.foreground : t.muted, 13)
          .flex_1()
          .font_medium(),
      );
    if (page === "Work" && work.count !== 0) {
      const count = work.count ?? "–";
      if (rail)
        item
          .relative()
          .child(
            stack()
              .absolute()
              .right(-4)
              .top(-2)
              .rounded(4)
              .w(6)
              .h(6)
              .bg(t.accent),
          );
      else
        item.child(
          text(count, t.accent, 12)
            .bg(t.accent.slice(0, 7) + "18")
            .rounded(5)
            .px(6)
            .py(2),
        );
    }
    if (page === "MCP servers" && mcpAttention(s.data)) {
      const dot = stack().rounded(4).w(7).h(7).bg(t.ansi3);
      item.relative().child(rail ? dot.absolute().right(-4).top(-2) : dot);
    }
    const id =
      page === "Settings"
        ? "workflow-defaults"
        : page === "Revisions"
          ? "workflow-nav-Revisions"
          : "section-" + page;
    const destination = button(
      id,
      item,
      (cx) => (local ? factoryDestination(v, cx, page) : go(cx, page)),
      active ? "selected" : "tab",
      blocked,
    )
      .w_full()
      .h(33)
      .px(rail ? 0 : 10)
      .selected(active)
      .accessibility_label(label)
      .tooltip(
        page === "Work" && work.count ? label + " · " + work.count : label,
      );
    return rail ? destination.justify_center() : destination.justify_start();
  }
  for (const [group, items] of groups) {
    if (!d.activeRevision && group !== "Factory") continue;
    if (!rail)
      nav.child(
        row()
          .h(37)
          .flex_none()
          .pt(9)
          .px(10)
          .child(text(group.toUpperCase(), t.muted, 11).font_family("Menlo")),
      );
    else nav.child(stack().h(1).bg(t.border).my(8));
    for (const [page, label, symbol] of items) {
      const local = group === "Factory" && page !== "Revisions";
      if (!d.activeRevision && local && page !== "Workflow") continue;
      nav.child(dest(page, label, symbol, local));
    }
  }
  bar
    .child(nav)
    .child(stack().h(1).bg(t.border).mb(8))
    .child(dest("Machines", "Machines", "monitor"));
  return bar;
}

export function drawer(v) {
  const width = Math.min(226, (v.panelWidth ?? 388) - 56);
  const close = (cx) => {
    v.state.drawer = false;
    cx.notify();
  };
  const layer = row().absolute().inset_0().items_start().gap(11).flex_nowrap();
  layer.child(
    stack()
      .id("drawer-scrim")
      .absolute()
      .inset_0()
      .bg("#030509be")
      .on_mouse_down("left", (_, cx) => cx.stop_propagation())
      .on_click((_, cx) => {
        cx.stop_propagation();
        close(cx);
      }),
  );
  layer.child(
    sidebar(v, false, width).on_mouse_down("left", (_, cx) =>
      cx.stop_propagation(),
    ),
  );
  layer.child(
    button("close-drawer", icon("close", theme().foreground), close)
      .h(30)
      .w(30)
      .px(0)
      .mt(16)
      .accessibility_label("Close navigation"),
  );
  return layer;
}

export function toolbar(v) {
  const s = v.state,
    t = theme(),
    d = s.data;
  const header = row()
    .min_h(64)
    .flex_none()
    .gap(v.narrow ? 10 : 14)
    .px(v.narrow ? 16 : 22)
    .py(9)
    .border_b_1()
    .border_color(t.border);
  const toggle = button(
    "toggle-sidebar",
    icon(
      v.narrow ? "menu" : "sidebar",
      v.narrow ? t.foreground : t.muted,
      v.narrow ? 20 : 17,
    ),
    (cx) => toggleSidebar(v, cx),
    "link",
  )
    .px(2)
    .accessibility_label("Toggle sidebar")
    .tooltip("Toggle sidebar");
  if (!s.fullSource || s.factoryReview || v.factoryEdit?.visual)
    header.child(toggle);
  const back = () =>
    button(
      "back-page",
      icon("back", t.foreground, 16),
      (cx) => v.back(cx),
      "link",
      s.pending,
    )
      .px(2)
      .accessibility_label("Back")
      .tooltip("Back  ⌘[");
  if (s.page === "Runs" && !s.selected && s.eventPage) {
    header
      .child(back())
      .child(
        title(
          s.eventPage.review ? "Review event access" : "Event deliveries",
          19,
        ).flex_1(),
      );
    if (!s.eventPage.review)
      header.child(
        button(
          "refresh-events",
          "Refresh",
          (cx) => v.refresh(cx),
          "link",
          s.pending || s.loading,
        ),
      );
    return header;
  }
  if (showingConflict(v))
    return header
      .child(
        button(
          "back-conflict",
          icon("back", t.foreground),
          (cx) => {
            v.factoryEdit.keepLocal = true;
            cx.notify();
          },
          "link",
          s.pending,
        ).accessibility_label("Back to local edits"),
      )
      .child(title("Draft conflict", 19));
  if (!s.editing && !s.factoryReview && s.page === "Revisions" && !s.source) {
    if (s.revision)
      return header
        .child(back())
        .child(title("Files & details", 19).flex_1())
        .child(note("Read only · " + short(s.revision)));
    header.child(title("History", 19).flex_1());
    if (d.activeRevision)
      header.child(
        viewSwitch(
          v,
          false,
          () => {},
          (cx) => v.navigate(cx, "YAML", null, d.activeRevision),
          false,
          s.pending || s.loading || !s.online,
        ),
      );
    return header.child(
      button(
        "import-history",
        "Import factory…",
        (cx) => v.chooseFactory(cx),
        "",
        s.pending || s.loading || !s.online,
      ),
    );
  }
  if (s.editing && !s.factoryReview) return header;
  if (!s.selected && !s.factoryReview) {
    if (s.page === "Quality") {
      const selection = qualitySelection(d.quality, s.metric);
      if (selection || s.qualityOrigin) header.child(back());
      if (selection)
        return header.child(
          title(
            selection.title + "  ·  " + selection.cases.length,
            19,
          ).flex_1(),
        );
      if (v.workspaceWidth >= 555) {
        header.child(title("Quality", 19));
        qualityControls(v, header);
        return header;
      }
    }
    if (s.proposal || s.benchmark || s.investigation || s.review)
      return header.child(back()).child(
        title(changeTitle(s), v.narrow ? 17 : 19)
          .truncate()
          .flex_1(),
      );
  }
  let name =
    groups.flatMap((g) => g[1]).find(([key]) => key === current(v))?.[1] ??
    s.page;
  if (s.factoryReview)
    name = s.factoryReview.repository?.conflicts.length
      ? "Compare changes"
      : s.factoryReview.kind === "disk"
        ? "Review activation"
        : s.factoryReview.blocked || s.factoryReview.kind === "approve"
          ? "Review improvement"
          : s.factoryReview.kind === "restore"
            ? "Review restore"
            : "Review changes";
  else if (s.selected)
    name = d.detail?.runId === s.selected ? d.detail.task.task : "Run";
  else if (s.page === "New run")
    name = s.preview?.entry
      ? "Review start"
      : s.preview
        ? "Review schedule"
        : "New run";
  else if (s.page === "Runs")
    name += "  ·  " + d.runs.filter((r) => !r.dismissed).length;
  const history = !!(
    s.revision &&
    ["Blueprint", "Revisions"].includes(s.page) &&
    !s.factoryReview &&
    d.graph?.revision === s.revision &&
    (s.source || s.page === "Blueprint")
  );
  if (!s.online && s.error && s.page === "Work" && !s.selected && !s.review)
    return header.child(title(name, 19).flex_1()).child(
      row()
        .child(icon("offline", t.ansi3, 16))
        .child(text("Reconnecting…", t.ansi3, 13)),
    );
  if (history) {
    const readOnly = row()
      .gap(6)
      .px(9)
      .h(30)
      .rounded(6)
      .bg(t.raised)
      .child(icon("lock", t.muted, 13))
      .tooltip("Read only");
    if (!v.narrow) readOnly.child(note("Read only"));
    header
      .child(back())
      .child(title("History", v.narrow ? 17 : 19).flex_1())
      .child(readOnly);
    header.child(
      viewSwitch(
        v,
        !!s.source,
        (cx) => v.navigate(cx, "Blueprint", null, s.revision),
        (cx) => v.showYaml(cx),
        s.pending || s.loading,
        s.pending || s.loading || !s.online,
      ),
    );
    return header;
  }
  if (
    s.factoryReview ||
    s.selected ||
    s.page === "New run" ||
    s.source ||
    (s.revision && s.page !== "Revisions")
  )
    header.child(back());
  if (s.factoryReview) {
    const r = s.factoryReview;
    return header
      .child(title(name, v.narrow ? 17 : 19).flex_1())
      .child(
        note(
          r.kind === "restore"
            ? short(r.base) + " → " + short(r.candidate)
            : "Base " + short(r.base),
        ),
      );
  }
  if (
    v.narrow &&
    !s.selected &&
    !s.factoryReview &&
    !s.revision &&
    s.page !== "New run"
  ) {
    header.child(
      stack()
        .gap(1)
        .flex_1()
        .child(title(name, 17).truncate())
        .child(note(d.root.split("/").pop() + "  ·  This Mac").truncate()),
    );
    header.child(
      s.page === "Schedules" ? newSchedule(v) : newRun(v, "toolbar-new-run"),
    );
    return header;
  }
  const opened =
    s.selected && d.detail?.runId === s.selected && openArtifact(v, d.detail);
  if (opened) {
    header.child(title(opened.name, 19).flex_1().truncate());
    if (!v.narrow) header.child(note(artifactOrigin(opened)));
    return header;
  }
  header.child(title(name, 19).flex_1().truncate());
  if (s.selected && d.detail?.runId === s.selected && !v.narrow) {
    const r = d.detail;
    header.child(
      r.state === "await_owner"
        ? note(
            "Attempt " +
              r.attempt +
              " of " +
              r.limit +
              (r.runId.length <= 12 ? "  ·  " + r.runId : ""),
          ).truncate()
        : r.state === "queued"
          ? queuedBadge(d.runs.find((item) => item.runId === r.runId))
          : badge(r.state),
    );
  } else if (!s.selected && s.page === "Schedules")
    header.child(newSchedule(v));
  else if (firstRun(s)) header.child(text("✓  Factory active", t.ansi2));
  else if (s.page === "Work" && !s.selected && !s.review && d.runs.length)
    header.child(note("Most recent first"));
  return header;
}
