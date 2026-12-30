import { prepareAutomation } from "./automations.js";
import { stageTitle } from "../model.js";

export const displayName = (name) =>
  name ? name[0].toUpperCase() + name.slice(1) : "";
export const skillPath = (worker, name) =>
  (worker ? "workers/" + worker + "/" : "") + "skills/" + name + "/SKILL.md";

export function sectionOf(v) {
  const s = v.state,
    d = v.factoryEdit,
    e = d?.visual;
  if (e?.pane === "automations") return "Automations";
  if (!s.editing || !e) return s.factorySection || "Workflow";
  if (
    e.pane === "worker" ||
    e.pane === "delete" ||
    e.preview?.kind === "newWorker"
  )
    return "Workers";
  if (e.pane === "skills" || e.pane === "shared") return "Skills";
  if (e.pane === "mcp") return "MCP servers";
  if (e.index > e.form.stages.length || e.pane === "scoring") return "Settings";
  return "Workflow";
}

export function currentWorker(v) {
  const d = v.factoryEdit,
    e = d.visual,
    form = e?.form ?? d.form;
  const name =
    v.state.worker ?? form?.stages[e?.index ?? v.state.stageIndex]?.worker;
  return form?.workers.find((w) => w.name === name) ?? form?.workers[0];
}

export function factoryDestination(v, cx, destination) {
  const s = v.state,
    e = v.factoryEdit?.visual;
  if (s.pending || (e?.preview && s.editing)) return;
  const previous = sectionOf(v);
  s.drawer = false;
  s.menu = null;
  s.modelPicker = null;
  s.fullSource = false;
  s.factorySection = destination;
  if (!s.editing || s.factoryReview) {
    v.navigate(cx, "Blueprint", null, null, { section: destination });
    return;
  }
  if (destination === "Automations") {
    const d = v.factoryEdit;
    d.automation = {};
    prepareAutomation(v);
    if (!e) return cx.notify();
    if (d.diagnostic) {
      s.factorySection = previous;
      s.notice = "Fix the highlighted issue before opening Automations.";
      return cx.notify();
    }
    e.pane = "automations";
    return v.editFactory(cx, "factory.yaml");
  }
  if (
    previous === "Automations" &&
    !e &&
    !v.factoryEdit.diagnostic &&
    !v.factoryEdit.automation?.source
  ) {
    return v.editFactory(cx, null, s.stageIndex ?? 0);
  }
  if (!e) {
    const path = sectionPath(v);
    if (path) return v.editFactory(cx, path);
    if (!v.factoryEdit.form || v.factoryEdit.diagnostic) {
      s.factorySection = previous;
      s.notice = "There are no files in " + destination + " in this draft.";
      return cx.notify();
    }
    return v.editFactory(
      cx,
      null,
      Math.min(s.stageIndex ?? 0, v.factoryEdit.form.stages.length - 1),
    );
  }
  const form = e.form;
  const stage = Math.min(s.stageIndex ?? 0, form.stages.length - 1);
  e.menu = false;
  e.preview = null;
  e.hover = null;
  e.index = stage;
  if (destination === "Settings")
    e.index = form.stages.length + (s.scoring ? 0 : 1);
  e.pane =
    destination === "Workers"
      ? "worker"
      : destination === "Skills"
        ? "skills"
        : destination === "MCP servers"
          ? "mcp"
          : destination === "Settings" && s.scoring
            ? "scoring"
            : null;
  cx.notify();
}

export function restoreDestination(v) {
  const e = v.factoryEdit?.visual,
    s = v.state;
  if (!e || !s.data.activeRevision || !s.factorySection) return;
  if (s.factorySection === "Workflow") e.pane = null;
  if (s.factorySection === "Workers") e.pane = "worker";
  if (s.factorySection === "Skills") e.pane = "skills";
  if (s.factorySection === "MCP servers") e.pane = "mcp";
  if (s.factorySection === "Settings") {
    e.index = e.form.stages.length + (s.scoring ? 0 : 1);
    e.pane = s.scoring ? "scoring" : null;
  }
}

function sourceResources(v, files) {
  const workers = [],
    skills = [];
  let scorer;
  const paths = new Set(files.map((f) => f.path));
  const graph = v.state.data.graph;
  const stages =
    graph && graph.revision === v.factoryEdit.source
      ? (graph.stages ?? [])
      : [];
  const prompts = new Map();
  for (const [index, stage] of stages.entries()) {
    const path = stage.promptSource;
    if (path && path !== "factory.yaml" && paths.has(path))
      prompts.set(path, {
        path,
        label: stageTitle(stages, index) + " prompt",
        index,
      });
  }
  for (const { path } of files) {
    const worker = /^workers\/([^/]+)\/worker\.md$/.exec(path);
    const skill = /^(?:workers\/([^/]+)\/)?skills\/([^/]+)\/SKILL\.md$/.exec(
      path,
    );
    if (worker) workers.push({ name: worker[1], file: path });
    else if (skill) skills.push({ worker: skill[1], name: skill[2] });
    else if (/^scorers\/[^/]+\/scorer\.md$/.test(path)) scorer = path;
    else if (path.startsWith("stages/") && !prompts.has(path))
      prompts.set(path, { path, label: path.slice("stages/".length) });
  }
  return { workers, skills, scorer, prompts: [...prompts.values()] };
}

export function sectionFiles(v, section = sectionOf(v)) {
  const s = v.state,
    d = v.factoryEdit;
  if (!s.data.activeRevision || s.fullSource)
    return d.files
      .filter((f) => f.current !== null || f.content !== null)
      .map((f) => {
        const stages = d.form?.stages ?? [];
        const index = s.fullSource
          ? -1
          : stages.findIndex((stage) => stage.promptFile === f.path);
        if (index >= 0)
          return {
            path: f.path,
            label: stageTitle(stages, index) + " prompt",
            index,
          };
        return { path: f.path, label: f.path };
      });
  const form =
    d.visual?.form ??
    d.form ??
    sourceResources(
      v,
      d.files.filter((f) => f.current !== null),
    );
  if (section === "Automations")
    return d.files
      .filter((f) => f.current !== null && f.path.startsWith("automations/"))
      .map((f) => ({ path: f.path, label: f.path.split("/")[1] }));
  if (section === "Workers")
    return form.workers
      .filter((w) => !w.shared || w.shared.local)
      .map((w) => ({
        path: w.file,
        label: displayName(w.name),
        worker: w.name,
      }));
  if (section === "MCP servers")
    return [
      { path: "factory.yaml", label: "Defaults" },
      ...form.workers
        .filter((w) => w.mcp?.some((m) => !m.inherited))
        .map((w) => ({ path: w.file, label: displayName(w.name) })),
    ];
  if (section === "Skills")
    return form.skills
      .map((a) => ({
        path: skillPath(a.worker, a.name),
        label: a.name + " · " + (displayName(a.worker) || "Shared"),
      }))
      .sort((a, b) => Number(b.path === s.skill) - Number(a.path === s.skill));
  const root = {
    path: "factory.yaml",
    label: section === "Settings" ? "Defaults" : "Blueprint",
  };
  if (section === "Settings")
    return [
      root,
      ...(form.scorer
        ? [{ path: form.scorer, label: "Delivery scoring" }]
        : []),
      ...d.files
        .filter(
          (f) =>
            (f.path.startsWith("runners/") || f.path.startsWith("imports/")) &&
            f.current !== null,
        )
        .map((f) => ({ path: f.path, label: f.path })),
    ];
  if (form.prompts) return [root, ...form.prompts];
  const items = [root];
  for (const [index, stage] of form.stages.entries()) {
    const path = stage.promptFile;
    if (path && !items.some((item) => item.path === path))
      items.push({
        path,
        label: stageTitle(form.stages, index) + " prompt",
        index,
      });
  }
  return items;
}

export function sectionPath(v) {
  const section = sectionOf(v),
    files = sectionFiles(v);
  if (section === "Workers") {
    const name = currentWorker(v)?.name ?? v.state.worker;
    return (files.find((f) => f.worker === name) ?? files[0])?.path;
  }
  if (section === "Settings" && v.state.importSettings)
    return (
      files.find((f) => f.path.startsWith("imports/"))?.path ?? files[0]?.path
    );
  if (
    section === "Settings" &&
    v.state.runnerSettings &&
    files.some((f) => f.path === v.state.runnerDefinition)
  )
    return v.state.runnerDefinition;
  if (
    section === "Settings" &&
    v.state.scoring &&
    files[1]?.label === "Delivery scoring"
  )
    return files[1].path;
  return files[0]?.path;
}
export function selectedSkill(v) {
  const s = v.state,
    e = v.factoryEdit.visual;
  return (
    e.skills.find((a) => a === e.selectedSkill) ||
    e.skills.find((a) => skillPath(a.worker, a.name.value()) === s.skill) ||
    e.skills.find((a) => !a.worker) ||
    e.skills[0]
  );
}
export function chooseSkill(v, cx, a) {
  v.factoryEdit.visual.selectedSkill = a;
  v.state.skill = skillPath(a.worker, a.name.value());
  factoryDestination(v, cx, "Skills");
}
