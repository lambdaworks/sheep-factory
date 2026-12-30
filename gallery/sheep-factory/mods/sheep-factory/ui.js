import { removalDialog } from "./views/removal.js";
import { eventPage } from "./views/event-deliveries.js";
import { showingConflict } from "./views/factory-model.js";
import {
  setupStep,
  setupProgress,
  inset,
  measure,
} from "./views/workflow-ui.js";
import { ready } from "./views/setup.js";
import { sidebar, toolbar, drawer, shellLayout } from "./views/sidebar.js";
import { automationSection } from "./views/automation-model.js";
import { factoryEditor, editorFooter } from "./views/factory-editor.js";
import { workerDialog } from "./views/visual-editor.js";
import { v_flex } from "gpui-base";
import { theme } from "herdr";
import { overview, projectHint } from "./model.js";
import {
  row,
  stack,
  text,
  note,
  heading,
  icon,
  button,
  controls,
  notice,
  shortcuts,
} from "./views/shared.js";
import { harnessDialog } from "./views/harnesses.js";
import { machineDialog } from "./views/machines.js";
import { listing, reconnecting } from "./views/inbox.js";
import { blueprint } from "./views/blueprint.js";
import { intake, intakeActions } from "./views/intake.js";
import { detail, runActions } from "./views/delivery.js";
import { qualityView } from "./views/quality.js";
import { changeFooter } from "./views/change-detail.js";
import { improveView, investigationFooter } from "./views/improve.js";
import { revisionFiles, revisionView } from "./views/revisions.js";
import { projectList, scheduleList } from "./views/projects.js";

export function renderPanel(v, cx) {
  const t = theme(),
    s = v.state,
    d = s.data;
  const step = setupStep(v);
  const root = v_flex()
    .id("factory-panel")
    .relative()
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
        v.panelHeight !== size.height ||
        v.panelWidth !== size.width
      ) {
        if (size.width >= 768) s.drawer = false;
        v.panelWidth = size.width;
        v.panelHeight = size.height;
        v.compactWorkflow = compactWorkflow;
        v.narrow = narrow;
        cx.notify();
      }
    })
    .on_key_down((e, cx) => v.keyboard(cx, e.keystroke));
  const machines = !!s.picker?.machines;
  const switching = !!s.picker && !machines;
  const offline =
    !s.online &&
    s.error &&
    d &&
    s.page === "Work" &&
    !s.selected &&
    !s.review &&
    !s.editing &&
    !s.picker;
  const shell = !!(
    d &&
    !step &&
    !switching &&
    s.page !== "Setup" &&
    (d.activeRevision || s.page !== "Experiments")
  );

  const panel = v_flex().flex_1().min_w(0).min_h(0).size_full();
  const conflict = showingConflict(v);
  const full =
    !conflict &&
    !!(s.fullSource && s.editing && !s.factoryReview && !v.factoryEdit?.visual);
  const layout = shellLayout(v, shell && !full);
  v.workspaceWidth = layout.workspace;
  const showDrawer = shell && !full && layout.compact && s.drawer;
  const showDelete =
    shell &&
    !conflict &&
    s.editing &&
    !s.factoryReview &&
    v.factoryEdit?.visual?.pane === "delete";
  const finish = () => {
    if (s.keys) panel.child(shortcuts());
    if (layout.inset) {
      const frame = row()
        .flex_1()
        .min_h(0)
        .gap(0)
        .items_stretch()
        .flex_nowrap();
      if (showDrawer) frame.child(v_flex().w(layout.inset).flex_none());
      else frame.child(sidebar(v, layout.rail));
      root.child(frame.child(panel));
    } else root.child(panel);
    if (s.harnessDialog) root.child(harnessDialog(v));
    else if (s.removal) root.child(removalDialog(v));
    else if (machines) root.child(machineDialog(v));
    else if (showDrawer) root.child(drawer(v));
    else if (showDelete) root.child(workerDialog(v));
    return root;
  };
  const head = shell ? toolbar(v) : null;
  if (!shell) {
    const bar = row()
      .px(step ? 22 : 15)
      .py(step ? 18 : 13)
      .bg(t.chrome)
      .justify_between();
    if (step) bar.min_h(72).border_b_1().border_color(t.border);
    const logo =
      v.narrow && d
        ? icon("crown-wave", t.foreground, 32)
        : icon("sheep-factory", t.foreground, 32).w(163);
    const brand = row()
      .gap(14)
      .child(logo.accessibility_label("Sheep Factory"));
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
              .w(Math.min(274, (v.panelWidth ?? 820) - 583))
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
      const projectName =
        name.length > max ? name.slice(0, max - 1) + "…" : name;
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
    else if (s.picker)
      bar.child(
        note(s.picker.remote ? "Cached · Read only" : "Projects and machines"),
      );
    panel.child(bar);
  }
  const automation = automationSection(v) ? v.factoryEdit?.automation : null;
  const sourceView =
    !conflict &&
    s.editing &&
    !s.factoryReview &&
    !switching &&
    (!automationSection(v) || (automation?.source && !automation.panel)) &&
    (!v.factoryEdit?.visual || v.factoryEdit.visual.pane === "changes");
  const workPage =
    !switching &&
    !s.review &&
    !s.editing &&
    !s.factoryReview &&
    (s.selected || ["New run", "Work", "Runs", "Schedules"].includes(s.page));
  const improving =
    !switching &&
    (s.review || ["Improve", "Quality", "Experiments"].includes(s.page));
  const body = v_flex()
    .id(
      "factory-" +
        ((switching && (s.picker.remote || "projects")) ||
          (conflict && "draft-conflict") ||
          (s.factoryReview &&
            (s.factoryReview.repository?.conflicts.length
              ? "compare-" + (s.factoryReview.index ?? 0)
              : "factory-diff")) ||
          (s.editing &&
            "factory-editor-" +
              (automation?.panel?.kind ??
                automation?.path ??
                v.factoryEdit?.visual?.index ??
                "yaml") +
              "-" +
              (v.factoryEdit?.visual?.pane ??
                v.factoryEdit?.visual?.preview?.kind ??
                "stage")) ||
          (s.selected &&
            [
              s.selected,
              v.run.key,
              v.run.tab,
              v.run.raw,
              v.run.action,
              v.run.reading,
            ].join("-")) ||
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
          s.rejecting ||
          s.investigation ||
          s.metric ||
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
          : s.editing && !s.factoryReview && !conflict
            ? 14
            : improving && !s.selected
              ? 14
              : workPage
                ? 15
                : 13,
    )
    .px(step || s.editing ? inset(v) : v.narrow ? 16 : 22)
    .py(
      step
        ? 24
        : s.factoryReview ||
            conflict ||
            s.page === "Revisions" ||
            workPage ||
            improving
          ? 20
          : s.editing && v.factoryEdit?.visual && !v.factoryEdit.visual.pane
            ? 24
            : 14,
    );
  if (sourceView || (!switching && !s.factoryReview && s.source && s.revision))
    body.overflow_hidden();
  else body.overflow_y_scrollbar();
  if (!s.location.cwd) {
    const [title, hint] = projectHint(s.location.remote);
    body.child(heading(title)).child(note(hint));
  }
  measure(v, "workspace", body);
  const notices = s.editing && !step ? measure(v, "notices", stack()) : body;
  if (notices !== body) notices.id("panel-notices").gap(14);
  if (s.error && !offline && !machines)
    notices
      .child(notice(s.error, "error"))
      .child(
        note(
          d
            ? "Last refresh " +
                d.refreshed +
                " · Writes disabled until reconnect."
            : "Retrying automatically.",
        ),
      );
  if (s.notice && !s.picker?.remote && !machines)
    notices.child(notice(s.notice, "warning"));
  if (notices !== body && (s.error || s.notice)) body.child(notices);
  if (switching) {
    projectList(v, body);
    panel.child(body);
    return finish();
  }
  if (!d && s.previous)
    body.child(
      row().child(
        button("cancel-switch", "← Previous project", (cx) => v.back(cx)),
      ),
    );
  if (d) {
    const work = overview(d);
    if (!shell && !step && s.page === "Experiments")
      body.child(
        button("back-setup", "← Setup", (cx) => v.navigate(cx, "Setup")),
      );
    if (head && (!s.editing || s.factoryReview)) panel.child(head);
    if (s.editing || s.factoryReview) {
      factoryEditor(v, body, head);
      if (head && !s.factoryReview) panel.child(head);
      panel.child(body);
      const footer = editorFooter(v);
      if (footer) panel.child(footer);
      return finish();
    }
    if (s.selected) {
      if (d.detail?.runId === s.selected) detail(v, body, d.detail);
      else body.child(note("Loading run…"));
    } else if (s.page === "Runs" && s.eventPage) {
      const footer = eventPage(v, body);
      panel.child(body);
      if (footer) panel.child(footer);
      return finish();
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
    else if (offline) reconnecting(v, body, work);
    else if (s.justBound && !d.runs.length && s.page === "Work" && !work.count)
      ready(v, body);
    else listing(v, body, work);
  }
  if (!d && s.loading) body.child(note("Reading the active checkout…"));
  if (d && s.selected && d.detail?.runId === s.selected) {
    panel.child(body);
    const actions = runActions(v, d.detail);
    if (actions) panel.child(actions);
    return finish();
  }
  if (d && !s.selected && (s.proposal || s.benchmark || s.investigation)) {
    const footer = s.investigation ? investigationFooter(v) : changeFooter(v);
    if (footer) {
      panel.child(body).child(footer);
      return finish();
    }
  }
  if (d && s.page === "New run" && v.draft) {
    panel.child(body).child(intakeActions(v));
    return finish();
  }
  panel.child(body);
  return finish();
}
