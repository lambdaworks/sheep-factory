import { setupStep, setupProgress, inset, link } from "./views/workflow-ui.js";
import { ready } from "./views/setup.js";
import { showPane } from "./views/workflow.js";
import { factoryEditor, editorFooter } from "./views/factory-editor.js";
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
import { listing } from "./views/inbox.js";
import { blueprint } from "./views/blueprint.js";
import { intake, intakeActions } from "./views/intake.js";
import { detail, runActions } from "./views/delivery.js";
import { qualityView } from "./views/quality.js";
import { changeFooter } from "./views/change-detail.js";
import { improveView } from "./views/improve.js";
import { revisionFiles, revisionView } from "./views/revisions.js";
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
    "Factory",
    [
      ["Blueprint", "Workflow"],
      ["YAML", "Source files"],
      ["Revisions", "History"],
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
];

function navigation(v, panel, body, work) {
  const s = v.state,
    d = s.data;
  if (s.page === "Setup" || setupStep(v)) return;
  if (!d.activeRevision && s.page === "Experiments") {
    body.child(
      row().child(
        button("back-setup", "← Setup", (cx) => v.navigate(cx, "Setup")),
      ),
    );
    return;
  }
  const firstRun = s.justBound && !d.runs.length && !work.count;
  const visible = d.activeRevision
    ? groups
    : groups.filter(([name]) => name === "Factory");
  const group = visible.find(([, items]) =>
    items.some(([page]) => page === s.page),
  );
  const tabs = row();
  for (const entry of visible) {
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
  const mainBar = row()
    .justify_between()
    .px(14)
    .pb(10)
    .bg(theme().chrome)
    .child(tabs);
  if (!firstRun)
    mainBar.child(
      note(
        (d.dirty ? "Uncommitted changes" : "Clean") +
          "  ·  " +
          (s.selected && d.detail?.runId === s.selected
            ? "Run revision " + short(d.detail.revision)
            : d.activeRevision
              ? "Active " + short(d.activeRevision)
              : "Setup required"),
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
        .child(heading(s.preview ? "Review schedule" : "New run")),
    );
  } else if (!group) {
    body.child(
      row().child(
        button("back-page", "← Back", (cx) => v.back(cx), "", s.pending),
      ),
    );
  } else if (!s.selected && !s.review && !s.proposal && !s.benchmark) {
    const links = row();
    const editing = group[0] === "Factory" && s.editing && !s.factoryReview;
    const current =
      s.page === "Blueprint" && s.source?.path === "factory.yaml"
        ? "YAML"
        : s.page;
    const e = editing && v.factoryEdit.visual;
    for (const [page, title] of group[1]) {
      if (editing && page === "YAML") continue;
      links.child(
        button(
          (editing ? "workflow-nav-" : "section-") + page,
          title,
          (cx) => {
            if (page === "YAML") return v.showYaml(cx);
            if (editing && page === "Blueprint") {
              if (e)
                return showPane(
                  v,
                  cx,
                  null,
                  Math.min(s.stageIndex ?? 0, e.form.stages.length - 1),
                );
              return v.editFactory(cx, null, s.stageIndex ?? 0);
            }
            if (page === "Blueprint" && s.page === "Blueprint" && s.source)
              return v.back(cx);
            v.navigate(cx, page);
          },
          page === current ? "selected" : "link",
          s.pending ||
            !!e?.preview ||
            (page === "YAML" && (!d.graph || !s.online || s.loading)),
        )
          .h(group[0] === "Factory" ? 31 : 28)
          .text_size(group[0] === "Factory" ? 13 : 12),
      );
    }
    if (group[0] === "Factory") {
      const bar = row().px(inset(v)).pt(16).justify_between().child(links);
      if (editing)
        bar.child(
          link(
            "workflow-defaults",
            "Defaults & scoring",
            (cx) => {
              const index = (d.graph?.stages.length ?? 0) + 1;
              if (e) return showPane(v, cx, null, e.form.stages.length + 1);
              v.editFactory(
                cx,
                null,
                v.factoryEdit.form
                  ? v.factoryEdit.form.stages.length + 1
                  : index,
              );
            },
            "settings",
            s.pending || !!e?.preview,
            theme().muted,
          ),
        );
      panel.child(mainBar).child(bar);
      return;
    } else if (firstRun) mainBar.child(links);
    else body.child(links);
  }
  panel.child(mainBar);
}

export function renderPanel(v, cx) {
  const t = theme(),
    s = v.state,
    d = s.data;
  const step = setupStep(v);
  const panel = v_flex()
    .id("factory-panel")
    .size_full()
    .min_w(0)
    .bg(t.surface)
    .text_color(t.foreground)
    .track_focus(v.rootFocus)
    .on_size_change((size, cx) => {
      const narrow = size.width < 520;
      const compactWorkflow = size.width < 700;
      if (
        v.narrow !== narrow ||
        v.compactWorkflow !== compactWorkflow ||
        v.panelWidth !== size.width
      ) {
        v.panelWidth = size.width;
        v.compactWorkflow = compactWorkflow;
        v.narrow = narrow;
        cx.notify();
      }
    })
    .on_key_down((e, cx) => v.keyboard(cx, e.keystroke));
  const bar = row()
    .px(step ? 22 : 15)
    .py(step ? 18 : 13)
    .bg(t.chrome)
    .justify_between();
  if (step) bar.min_h(72).border_b_1().border_color(t.border);
  const brand = row().child(
    text("HF", t.solid_foreground, 12)
      .font_semibold()
      .bg(t.solid)
      .p(7)
      .rounded(7),
  );
  if (!v.narrow || !d) brand.child(heading("Herdr Factory"));
  if (step) {
    if (v.compactWorkflow)
      brand.child(
        button(
          "project-picker",
          "▾",
          (cx) => v.navigate(cx, "Projects"),
          "tab",
          s.pending,
        )
          .accessibility_label("Switch project")
          .track_focus(v.pickerFocus),
      );
    else
      brand.child(
        button(
          "project-picker",
          text(d.root.replace(/^\/Users\/[^/]+/, "~"), t.muted, 13)
            .font_family("Menlo")
            .w(Math.min(274, (v.panelWidth ?? 820) - 563))
            .truncate(),
          (cx) => v.navigate(cx, "Projects"),
          "tab",
          s.pending,
        )
          .px(3)
          .track_focus(v.pickerFocus),
      );
  } else if (d && !s.picker) {
    const name = d.root.split("/").pop();
    const max = v.narrow ? 14 : 32;
    const projectName = name.length > max ? name.slice(0, max - 1) + "…" : name;
    brand.child(
      button(
        "project-picker",
        projectName + (v.narrow ? "  ▾" : "   /   Machines   ▾"),
        (cx) => v.navigate(cx, "Projects"),
        "",
        s.pending,
      ).track_focus(v.pickerFocus),
    );
  }
  bar.child(brand);
  if (step) bar.child(setupProgress(v, step));
  else if (s.justBound && !s.picker && !d.runs.length && !d.changes?.length)
    bar.child(text("✓  Factory active", t.ansi2));
  else if (s.picker) {
    bar.child(
      note(s.picker.remote ? "Cached · Read only" : "Projects and machines"),
    );
  } else if (d && s.page !== "New run" && s.page !== "Setup") {
    bar.child(
      button(
        "new-run",
        d.activeRevision ? "+ New run" : "Setup options",
        (cx) => v.navigate(cx, d.activeRevision ? "New run" : "Setup"),
        "primary",
        s.pending || !s.online,
      ),
    );
  }
  panel.child(bar);
  const sourceView =
    s.editing &&
    !s.factoryReview &&
    !s.picker &&
    (!v.factoryEdit?.visual || v.factoryEdit.visual.pane === "changes");
  const body = v_flex()
    .id(
      "factory-" +
        ((s.picker && (s.picker.remote || "projects")) ||
          (s.factoryReview && "factory-diff") ||
          (s.editing &&
            "factory-editor-" +
              (v.factoryEdit?.visual?.index ?? "yaml") +
              "-" +
              (v.factoryEdit?.visual?.pane ??
                v.factoryEdit?.visual?.preview?.kind ??
                "stage")) ||
          (s.selected &&
            [s.selected, v.run.key, v.run.tab, v.run.raw].join("-")) ||
          (s.page === "Revisions" &&
            s.revision &&
            ["files", s.revision, s.source?.path].join("-")) ||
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
          (s.page === "Setup" && s.setup) ||
          s.page),
    )
    .flex_1()
    .min_h(0)
    .min_w(0)
    .gap(
      step === 2
        ? v.factoryEdit?.visual?.pane === "rework"
          ? 40
          : 22
        : step === 3
          ? 17
          : s.editing
            ? 20
            : 13,
    )
    .px(step || s.editing ? inset(v) : v.narrow ? 12 : 18)
    .py(step ? 24 : s.editing ? 18 : 14);
  // Native editors own the scroll offset. Keep the page header outside it.
  if (sourceView) body.overflow_hidden();
  else body.overflow_y_scrollbar();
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
            : "Retrying automatically.",
        ),
      );
  if (s.notice && !s.picker?.remote) body.child(text(s.notice, t.blocked));
  if (s.picker) {
    projectList(v, body);
    return panel.child(body);
  }
  if (!d && s.previous)
    body.child(
      row().child(
        button("cancel-switch", "← Previous project", (cx) => v.back(cx)),
      ),
    );
  if (d) {
    const work = overview(d);
    navigation(v, panel, body, work);
    if (s.editing || s.factoryReview) {
      factoryEditor(v, body);
      return panel.child(body).child(editorFooter(v));
    }
    if (s.selected) {
      if (d.detail?.runId === s.selected) detail(v, body, d.detail);
      else body.child(note("Loading run…"));
    } else if (s.page === "Schedules") scheduleList(v, body);
    else if (s.page === "Revisions") {
      if (s.revision) revisionFiles(v, body);
      else if (d.history)
        revisionView(v, body, d.history, !controls(v) || s.loading);
      else body.child(note("Loading revision history…"));
    } else if (s.page === "Blueprint") blueprint(v, body);
    else if (s.page === "Quality") qualityView(v, body);
    else if (
      s.review ||
      s.page === "Setup" ||
      s.page === "Improve" ||
      s.page === "Experiments"
    )
      improveView(v, body);
    else if (s.page === "New run") intake(v, body);
    else if (s.justBound && !d.runs.length && s.page === "Work" && !work.count)
      ready(v, body);
    else listing(v, body, work);
  }
  if (!d && s.loading) body.child(note("Reading the active checkout…"));
  if (d && s.selected && d.detail?.runId === s.selected)
    return panel.child(body).child(runActions(v, d.detail));
  if (d && !s.selected && (s.proposal || s.benchmark)) {
    const footer = changeFooter(v);
    if (footer) return panel.child(body).child(footer);
  }
  if (d && s.page === "New run" && v.draft)
    return panel.child(body).child(intakeActions(v));
  panel.child(body);
  if (s.keys)
    panel.child(
      note(
        "⌘K  Projects    ⌥⌘1  Work    ⌥⌘2  Factory    ⌥⌘3  Improve    ⇧⌘N  New run    ⌥⌘B  Back    ⌘R  Check now",
      )
        .px(15)
        .py(8),
    );
  if (!d || step) return panel;
  return panel.child(
    row()
      .justify_between()
      .px(15)
      .py(8)
      .bg(t.chrome)
      .child(
        note(
          s.pending ? "Saving…" : canGoBack(s) ? "Esc  Back" : "⌘K  Projects",
        ),
      )
      .child(
        button(
          "shortcuts",
          s.keys ? "Hide keys" : "Keys",
          (cx) => {
            s.keys = !s.keys;
            cx.notify();
          },
          "tab",
        ),
      ),
  );
}
