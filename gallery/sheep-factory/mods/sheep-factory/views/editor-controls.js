import { serverPicker, factoryServers } from "./mcp.js";
import { hasConflict } from "./factory-model.js";
import { invalidAttempts } from "../model.js";
import { theme } from "herdr";
import { row, text, button, icon, note } from "./shared.js";
import { title } from "./workflow-ui.js";
import { selector } from "./selector.js";
import { showPane, workerUsage, startPreview } from "./workflow.js";
import { unsaved } from "./draft-save.js";
import { control } from "./visual-editor.js";
import {
  selectedSkill,
  chooseSkill,
  currentWorker,
  sectionOf,
  sectionFiles,
  displayName,
  factoryDestination,
  skillPath,
} from "./factory-navigation.js";

const workerIcon = (role) =>
  ({ implement: "build", review: "review", foreman: "scope" })[role] ??
  "worker";
export function workerSelector(v) {
  const d = v.factoryEdit,
    s = v.state,
    form = d.visual?.form ?? d.form,
    current = currentWorker(v);
  const order = form.stages.map((stage) => stage.worker);
  const rank = (w) =>
    order.includes(w.name) ? order.indexOf(w.name) : order.length;
  const items = [...form.workers]
    .sort((a, b) => rank(a) - rank(b))
    .map((w) => ({
      id: "select-worker-" + w.name,
      label: displayName(w.name),
      meta: w.role,
      icon: workerIcon(w.role),
      detail: workerUsage(form, w.name) || "Unassigned",
      selected: w.name === current.name,
      pick(cx) {
        s.worker = w.name;
        if (!d.visual) return v.editFactory(cx, w.file);
        cx.notify();
      },
    }));
  items.push({
    id: "create-worker",
    icon: "plus",
    label: "Create worker…",
    pinned: true,
    disabled: !!d.diagnostic,
    pick(cx) {
      if (d.visual) startPreview(v, cx, control, "newWorker", 0);
      else {
        s.workerIntent = "newWorker";
        v.editFactory(cx, null, s.stageIndex ?? 0);
      }
    },
  });
  return selector(
    v,
    "worker-selector",
    displayName(current.name),
    "worker",
    items,
    {
      worker: true,
      search: "Find a worker…",
      empty: "No matching workers",
      disabled: !!d.visual?.preview || d.visual?.pane === "delete",
    },
  );
}

export function sourceSelector(v) {
  const s = v.state,
    d = v.factoryEdit,
    files = sectionFiles(v);
  const path = d.visual ? "factory.yaml" : d.file.path;
  const current = files.find((f) => f.path === path);
  const items = files.map((f, i) => ({
    id: "draft-file-" + i,
    label: f.label,
    icon: f.path === "factory.yaml" ? "visual" : "file",
    selected: f.path === path,
    detail: !s.fullSource && f.label !== f.path ? f.path : null,
    pick(cx) {
      if (!s.fullSource) {
        if (f.index !== undefined) s.stageIndex = f.index;
        if (f.worker) s.worker = f.worker;
        if (sectionOf(v) === "Skills") s.skill = f.path;
        if (sectionOf(v) === "Settings") {
          s.importSettings = f.path.startsWith("imports/");
          s.runnerSettings = f.path.startsWith("runners/");
          if (s.runnerSettings) s.runnerDefinition = f.path;
          s.scoring =
            !s.importSettings && !s.runnerSettings && f.path !== "factory.yaml";
        }
      }
      v.editFactory(cx, f.path);
    },
  }));
  return selector(
    v,
    "file-selector",
    s.fullSource
      ? "Switch file"
      : !s.data.activeRevision && path === "factory.yaml"
        ? "Blueprint"
        : (current?.label ?? path),
    s.fullSource
      ? "folder"
      : sectionOf(v) === "Settings"
        ? "settings"
        : sectionOf(v) === "Skills"
          ? "skills"
          : path === "factory.yaml"
            ? "visual"
            : "file",
    items,
    {
      width: 382,
      right: s.fullSource,
      search: s.fullSource ? "Find a file…" : null,
    },
  );
}

function scopePicker(v, section, raw) {
  const e = v.factoryEdit.visual,
    s = v.state;
  if (section === "Workers" && (e?.form ?? v.factoryEdit.form)?.workers?.length)
    return workerSelector(v);
  if (raw) return sourceSelector(v);
  if (section === "Settings") {
    const selected = s.importSettings
      ? 3
      : s.runnerSettings
        ? 2
        : s.scoring
          ? 1
          : 0;
    const items = ["Defaults", "Owner & scoring", "Runners", "Imports"].map(
      (label, i) => ({
        label,
        id: "settings-" + i,
        icon: "settings",
        selected: selected === i,
        pick(cx) {
          s.scoring = i === 1;
          s.runnerSettings = i === 2;
          s.importSettings = i === 3;
          factoryDestination(v, cx, "Settings");
        },
      }),
    );
    return selector(
      v,
      "settings-selector",
      items[selected].label,
      "settings",
      items,
    );
  }
  if (section === "MCP servers" && e) return serverPicker(v);
  if (section === "Skills") {
    const items = e.skills.map((a, i) => ({
      label:
        (a.name.value() || "New skill") +
        " · " +
        (displayName(a.worker) || "Shared"),
      id: "choose-skill-" + i,
      icon: "skills",
      selected: selectedSkill(v) === a,
      pick(cx) {
        chooseSkill(v, cx, a);
      },
    }));
    if (items.length)
      return selector(
        v,
        "skill-selector",
        items.find((a) => a.selected)?.label ?? "Skills",
        "skills",
        items,
        { disabled: !!e.preview },
      );
  }
}
export function openSource(v, cx) {
  const d = v.factoryEdit,
    s = v.state,
    section = sectionOf(v);
  s.factorySection = section;
  let path = "factory.yaml";
  if (section === "Workers") path = currentWorker(v).file;
  if (section === "Skills" && selectedSkill(v)) {
    const a = selectedSkill(v);
    path = s.skill = skillPath(a.worker, a.name.value());
  }
  if (section === "MCP servers" && s.mcpServer)
    path =
      factoryServers(v).find((m) => m.name === s.mcpServer)?.files[0] ?? path;
  if (section === "Settings" && s.scoring && d.visual.form.scorer)
    path = d.visual.form.scorer;
  if (
    section === "Settings" &&
    s.runnerSettings &&
    d.visual.form.execution?.runners.some((r) => r.file === s.runnerDefinition)
  )
    path = s.runnerDefinition;
  if (section === "Settings" && s.importSettings)
    path = d.files.find((f) => f.path.startsWith("imports/"))?.path ?? path;
  if (!d.files.some((f) => f.path === path)) {
    const alias = path.split("/")[1]?.slice(1);
    path =
      d.visual.form.components?.pins.find((p) => p.alias === alias)?.file ??
      "factory.yaml";
    s.factorySection = "Settings";
    s.importSettings = true;
  }
  v.editFactory(cx, path);
}
export function editorControls(v, head, toggle, raw) {
  const s = v.state,
    d = v.factoryEdit,
    e = d.visual,
    t = theme(),
    section = sectionOf(v);
  if (s.fullSource && raw) {
    head
      .child(
        button(
          "exit-full-source",
          "← " + section,
          (cx) => factoryDestination(v, cx, section),
          "link",
        ),
      )
      .child(text("/", t.muted, 15))
      .child(title("Full factory source", v.narrow ? 16 : 19).flex_1());
    if (!v.narrow)
      head.child(
        row()
          .child(icon("crown-wave-16", t.accent, 16))
          .child(note(s.data.root.split("/").pop()).max_w(170).truncate()),
      );
    return;
  }
  head.child(title(section, 19));
  const picker = scopePicker(v, section, raw);
  const secondRow = picker && (v.workspaceWidth ?? 820) < 560;
  if (picker && !secondRow) head.child(text("/", t.muted, 16)).child(picker);
  head.child(row().flex_1().justify_end().child(toggle));
  const dirty = unsaved(d);
  const actions = [
    {
      id: "menu-review",
      label: "Review changes",
      icon: "file",
      disabled:
        !s.online ||
        hasConflict(v) ||
        (e && invalidAttempts(e.inputs.attempts)) ||
        !!d.failure ||
        (!dirty && (!!d.diagnostic || (!d.token && !d.saving))),
      pick: (cx) => v.factoryAction(cx, "review"),
    },
    {
      id: "edit-all-source",
      label: "Edit full factory source",
      icon: "code",
      pick(cx) {
        s.factorySection = section;
        s.fullSource = true;
        v.editFactory(cx, e ? "factory.yaml" : d.file.path);
      },
    },
  ];
  if (section === "Workers" && currentWorker(v)) {
    const target = currentWorker(v);
    actions.push({
      id: "delete-worker",
      label: "Delete worker…",
      danger: true,
      pinned: true,
      icon: "trash",
      disabled: target.role === "foreman" || !!d.diagnostic,
      pick(cx) {
        s.worker = target.name;
        s.factorySection = "Workers";
        if (!e) {
          s.workerIntent = "delete";
          return v.editFactory(cx, null, s.stageIndex ?? 0);
        }
        showPane(v, cx, "delete");
      },
    });
  }
  head.child(
    selector(v, "factory-actions", "More actions", "more", actions, {
      width: 250,
      disabled: !!e?.preview || e?.pane === "delete",
    }),
  );
  if (secondRow) return picker;
}
