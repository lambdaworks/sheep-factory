import { div, svg } from "gpui-kit";
import { h_flex } from "gpui-base";
import {
  checking,
  exec,
  focused,
  shared,
  nextCommand,
  notify,
  panes,
  run,
  setShared,
  spaces,
  terminals,
  window,
} from "herdr";
import * as config from "./config.js";
import {
  localSpaces,
  spaceFolder,
  decisionCount,
  decisionUpdate,
  viewingProject,
  visibleKey,
  openSpace,
  runSpace,
  runSpacePlan,
  summary,
  viewerRuns,
} from "./space-model.js";

const mark = "mods/sheep-factory/icons/crown-wave-16.svg";
const labels = {
  await_owner: "Patch ready",
  await_gate: "Answer needed",
  inspection: "Inspection needed",
  exhausted: "Attempt limit reached",
};
const menuKey = "sheep-factory.menu";
const { node, cli } = config;
const launch = { node, viewer: config.panes };
const current = () => localSpaces(spaces(), panes(), focused());

export function openFactoryAction(target) {
  setShared(menuKey, { ...target, expires: Date.now() + 30000 });
  run("sheep-factory-spaces.menu");
}

function openMenuTarget() {
  const target = shared(menuKey);
  if (!target) return;
  setShared(menuKey, null);
  const space = current().find((s) => s.id === target.id);
  if (space?.folder === target.folder && target.expires >= Date.now())
    openSpace(space, target, null, run, setShared, !!target.projectId);
}

export class FactorySpaces {
  constructor(cx) {
    this.rows = new Map();
    this.baselines = new Map();
    this.alerts = new Map();
    this.openedRuns = new Set();
    if (checking()) return;
    cx.spawn(async (cx) => {
      for (;;) {
        const command = await nextCommand();
        if (command === "menu") {
          openMenuTarget();
          continue;
        }
        const alert = this.alerts.get(command);
        if (!alert || alert.expires < Date.now()) continue;
        this.alerts.delete(command);
        this.open(alert.id, alert.project, alert.item);
        cx.notify();
      }
    });
    this.refresh(cx);
    cx.timer.every(5000, (cx) => this.refresh(cx));
  }
  open(id, project, item) {
    const space = current().find((s) => s.id === id);
    const row = this.rows.get(id);
    if (
      !space ||
      space.folder !== row?.folder ||
      row.project.root !== project.root ||
      row.project.projectId !== project.projectId
    )
      return;
    openSpace(space, row.project, item, run, setShared);
  }
  post(id, project, item) {
    const token =
      "review-" +
      Date.now().toString(36) +
      "-" +
      Math.random().toString(36).slice(2);
    this.alerts.set(token, { id, project, item, expires: Date.now() + 30000 });
    notify({
      title: "Sheep Factory · " + project.root.split("/").pop(),
      body:
        (labels[item.state] || "Factory change ready") +
        " · " +
        String(item.title).split("\n")[0],
      icon: mark,
      timeout: 8000,
      action: { name: "sheep-factory-spaces." + token },
    });
  }
  refresh(cx) {
    if (this.busy || window()?.visible === false) return;
    const list = current();
    const paths = [...new Set(list.map((s) => s.folder))];
    if (!paths.length) {
      this.rows.clear();
      this.baselines.clear();
      return;
    }
    this.busy = true;
    const runs = [...viewerRuns(terminals(), launch.viewer).keys()];
    cx.spawn(async (cx) => {
      try {
        const result = await exec(
          node,
          [cli, "panel", "spaces", JSON.stringify({ folders: paths, runs })],
          { timeout: 10000 },
        );
        if (result.code !== 0) throw Error();
        const rows = JSON.parse(result.stdout).result;
        const now = current();
        const next = new Map();
        const baselines = new Map();
        const visible = shared(visibleKey);
        for (const [key, alert] of this.alerts)
          if (alert.expires < Date.now()) this.alerts.delete(key);
        for (const space of now) {
          const project = rows[paths.indexOf(space.folder)];
          if (!project) continue;
          next.set(space.id, { folder: space.folder, project });
          if (!project.decisions || baselines.has(project.projectId)) continue;
          const { baseline, items } = decisionUpdate(
            this.baselines.get(project.projectId),
            project,
          );
          baselines.set(project.projectId, baseline);
          if (!viewingProject(now, visible, project.projectId))
            for (const item of items) this.post(space.id, project, item);
        }
        this.baselines = baselines;
        this.rows = next;
        this.followRuns(next);
      } catch {
        this.rows.clear();
      } finally {
        this.busy = false;
        cx.notify();
      }
    });
  }
  followRuns(rows) {
    const plan = runSpacePlan(
      rows,
      spaces(),
      panes(),
      terminals(),
      launch,
      this.openedRuns,
    );
    for (const space of plan.open) {
      this.openedRuns.add(space.runId);
      run("space.new", space.args);
    }
    for (const step of plan.close) run(step.command, step.args);
  }
  menuAction(space) {
    const row = this.rows.get(space.id);
    if (
      !row ||
      space.machine ||
      runSpace(row.folder, row.project) ||
      (!row.project.setup && !row.project.projectId)
    )
      return null;
    const { id } = space;
    if (current().find((s) => s.id === id)?.folder !== row.folder) return null;
    return {
      id,
      folder: row.folder,
      root: row.project.root,
      projectId: row.project.projectId,
      label: row.project.projectId ? "Remove factory…" : "Add factory…",
    };
  }
  indicator(space, t) {
    const row = this.rows.get(space.id);
    if (
      !row ||
      row.project.setup ||
      space.machine ||
      row.folder !== spaceFolder(space, focused(), panes()) ||
      runSpace(row.folder, row.project)
    )
      return div().size(0);
    const p = row.project;
    const count = decisionCount(p);
    const color = count ? t.ansi3 : p.running ? t.accent : t.muted;
    const stop = (_event, cx) => cx.stop_propagation();
    const el = h_flex()
      .id("sheep-" + space.id)
      .h(24)
      .flex_none()
      .gap(5)
      .px(4)
      .items_center()
      .rounded(6)
      .cursor_pointer()
      .text_color(color)
      .hover((style) => style.bg(t.hover))
      .tooltip(
        "Sheep Factory · " +
          p.root.split("/").pop() +
          "\n" +
          summary(p) +
          (p.decisions ? "\nOpen Inbox" : ""),
      )
      .on_mouse_down("left", stop)
      .on_mouse_up("left", stop)
      .on_click((event, cx) => {
        stop(event, cx);
        this.open(space.id, p);
      })
      .child(svg(mark).size(16));
    if (count)
      return el.child(
        div()
          .px(5)
          .rounded(5)
          .bg(t.raised)
          .text_size(12)
          .font_semibold()
          .child(String(count)),
      );
    if (p.running) return el.child(div().size(7).rounded(4).bg(color));
    return el;
  }
}
