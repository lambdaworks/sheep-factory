import { mcpReply } from "./mcp.js";
import {
  automationSection,
  visualAutomation,
  missingTrigger,
} from "./automation-model.js";
import {
  automationView,
  automationFooter,
  prepareAutomation,
} from "./automations.js";
import {
  checkCompletion,
  dismissCompletion,
  queueCompletion,
} from "./autocomplete.js";
import { draftReady, takeDraft } from "./opened-draft.js";
import { hasConflict, showingConflict, editSummary } from "./factory-model.js";
import {
  draftConflict,
  replaceDraft,
  reviewChanges,
} from "./factory-review.js";
import { repositoryFooter, repositoryNotice } from "./repository.js";
import { workFooter } from "./work-ui.js";
import { sourceSelector } from "./editor-controls.js";
import { scopeFor } from "./source-scope.js";
import { stageTitle, invalidAttempts } from "../model.js";
import { basics } from "./setup.js";
import { editorHeading, setupSummary, yamlChanges } from "./workflow-chrome.js";
import { action as primary, link, inset, rule, icon } from "./workflow-ui.js";
import {
  sectionOf,
  displayName,
  sectionPath,
  restoreDestination,
  factoryDestination,
} from "./factory-navigation.js";
import { showPane, startPreview, workflowPreview } from "./workflow.js";

import {
  value,
  draftInput,
  saveKey,
  unsaved,
  flushDraft,
} from "./draft-save.js";
import { diffText } from "./diff.js";
import { checkFile } from "../check.js";
import { planIssues } from "./model-checks.js";
import { modelSummary } from "./model-picker.js";
import {
  control,
  visualState,
  visualEditor,
  visualChanges,
  visualDirty,
} from "./visual-editor.js";
import { diagnostics, sourceEditor, pollAlerts } from "./source-editor.js";
import { EditorState } from "gpui-base";
import { theme } from "herdr";
import {
  button,
  controls,
  heading,
  note,
  path,
  row,
  stack,
  text,
} from "./shared.js";

const checkDelay = 250;
function checkNow(file) {
  const text = value(file);
  if (text === null || file.checkedText === text) return;
  file.issues = checkFile(file.path, text);
  file.checkedText = text;
  file.problemIndex = undefined;
  return true;
}

const cursorPoll = 200;
function lineAt(text, offset) {
  let line = 1;
  for (
    let i = text.indexOf("\n");
    i >= 0 && i < offset;
    i = text.indexOf("\n", i + 1)
  )
    line++;
  return line;
}
function trackCursor(v, cx) {
  const d = v.factoryEdit,
    file = d?.file;
  if (!file?.editor || file.current === null || d.visual || !v.state.editing)
    return;
  if (automationSection(v) && !d.automation?.source) return;
  checkCompletion(file, cx);
  const range = file.editor.selected_range();
  const line = lineAt(file.editor.value(), range.start);
  const moved =
    file.cursorStart !== range.start || file.cursorEnd !== range.end;
  if (moved) {
    file.reveal = file.cursorEnd === range.end ? range.start : range.end;
    file.cursorStart = range.start;
    file.cursorEnd = range.end;
    file.showIssue = null;
  }
  const checked =
    (!file.pendingCheck || Date.now() >= file.checkDue) && checkNow(file);
  const focused = pollAlerts(v, file, cx);
  if (!focused && !checked && !moved && line === file.cursorLine) return;
  file.cursorLine = line;
  cx.notify();
}

function select(v, cx, file, line) {
  const draft = v.factoryEdit;
  if (!file || !draft) return;
  if (draft.file) dismissCompletion(draft.file, cx);
  draft.file = file;
  const s = v.state;
  const scope =
    s.data.activeRevision && !s.fullSource ? s.factorySection : null;
  if (
    file.path === "factory.yaml" &&
    file.scope?.section !== (scope ?? undefined)
  ) {
    const text = value(file);
    const next = scopeFor(file, text, scope);
    if (file.scope || next) {
      file.pendingCheck?.cancel();
      file.pendingCheck = null;
      file.current = text;
      file.scope = next;
      file.editor = null;
      file.cursorLine = null;
    }
  }
  v.cursorTimer ??= cx.timer.every(cursorPoll, (cx) => trackCursor(v, cx));
  if (!file.editor) {
    file.offset = 0;
    file.showIssue = file.hoverIssue = null;
    file.anchor = null;
    file.editor = EditorState.new({
      language: /\.ya?ml$/i.test(file.path) ? "yaml" : "markdown",
      value: file.scope?.visible ?? file.current ?? "",
      soft_wrap: true,
      font_size: 13,
      font_family: "Menlo",
      folding: false,
      tab_size: 2,
    });
    const editor = file.editor;
    for (const event of ["focus", "blur"])
      editor.on(event, (_, c) => {
        if (file.editor !== editor) return;
        file.focused = event === "focus";
        if (!file.focused) dismissCompletion(file, c);
        c.notify();
      });
    file.editor.on("change", (_event, cx) => {
      if (draft !== v.factoryEdit || file.editor !== editor) return;
      file.showIssue = file.hoverIssue = null;
      file.reveal = editor.selected_range().end;
      if (file.path === "factory.yaml" || file.path.endsWith("/automation.md"))
        queueCompletion(v, file, cx);
      draft.status = "";
      if (!["unsupported", "unresolved"].includes(draft.diagnostic?.code))
        draft.diagnostic = null;
      draft.confirm = false;
      v.state.notice = "";
      file.pendingCheck?.cancel();
      file.checkDue = Date.now() + checkDelay;
      file.pendingCheck = cx.timer.after(checkDelay, (cx) => {
        file.pendingCheck = null;
        if (draft !== v.factoryEdit) return;
        checkNow(file);
        cx.notify();
      });
      cx.notify();
    });
  }
  checkNow(file);
  if (line) {
    file.cursorLine = line;
    const content = file.editor.value();
    const start = content
      .split("\n")
      .slice(0, line - 1)
      .reduce((n, t) => n + t.length + 1, 0);
    const end = content.indexOf("\n", start);
    file.editor.set_selected_range({
      start: Math.min(start, content.length),
      end: end < 0 ? content.length : end,
    });
    file.cursorStart = file.reveal = Math.min(start, content.length);
    file.cursorEnd = end < 0 ? content.length : end;
    file.editor.focus();
  }
  cx.notify();
}

function mergeEdits(draft, edits) {
  const updates = new Map(edits.map((e) => [e.path, e.content]));
  for (const e of edits)
    if (!draft.files.some((f) => f.path === e.path))
      draft.files.push({ path: e.path, content: null });
  for (const f of draft.files) {
    const next = updates.has(f.path) ? updates.get(f.path) : f.content;
    if (f.editor && value(f) !== next) {
      f.scope = null;
      f.editor = null;
      f.pendingCheck?.cancel();
      f.pendingCheck = null;
      f.checkedText = undefined;
      f.issues = [];
    }
    f.current = next;
  }
}

const editsKey = (d) => JSON.stringify(draftInput(d).edits);

function rawView(v, cx, form) {
  const d = v.factoryEdit;
  const stage = d.visual?.index;
  v.state.factorySection = v.state.data.activeRevision
    ? sectionOf(v)
    : "Workflow";
  d.form = form ?? d.visual?.form ?? d.form;
  d.visual = null;
  v.state.modelPicker = null;
  const path =
    v.state.requestedFile ??
    (v.state.data.activeRevision && !v.state.fullSource
      ? sectionPath(v)
      : null);
  const file =
    d.files.find((f) => f.path === path && f.current !== null) ??
    d.files.find((f) => f.path === "factory.yaml");
  select(v, cx, file);
  const line = d.form?.stages[stage]?.yamlLine;
  if (
    file.path === "factory.yaml" &&
    line &&
    file.scope?.section !== "Settings"
  ) {
    select(v, cx, file, line - (file.scope?.offset ?? 0));
    file.centerStage = !v.state.data.activeRevision;
  }
}

function applyVisual(v, cx, action, workflow) {
  const s = v.state,
    d = v.factoryEdit;
  if (action === "yaml" && !visualDirty(d.visual)) {
    rawView(v, cx);
    return;
  }
  const patch = visualChanges(d.visual);
  const keys = patch.skills.map((skill) =>
    JSON.stringify([skill.worker, skill.name]),
  );
  if (
    new Set(keys).size !== keys.length ||
    d.visual?.skills.some(
      (skill) =>
        skill.fresh &&
        d.visual.skills.some(
          (other) =>
            other !== skill &&
            other.worker === skill.worker &&
            other.name.value().trim() === skill.name.value().trim(),
        ),
    )
  ) {
    s.notice =
      "Use a distinct name for each skill in a worker or shared folder.";
    cx.notify();
    return;
  }
  v.validate(cx, {
    command: "visualFactory",
    next: action,
    fromPreview: !!(workflow && d.visual?.preview),
    ...draftInput(d),
    ...patch,
    ...(workflow ? { workflow } : {}),
  });
}

function visualIntents(v, cx, form, next) {
  const s = v.state,
    d = v.factoryEdit;
  if (next === "visual" && s.workerIntent === "newWorker")
    startPreview(v, cx, control, "newWorker", 0);
  if (next === "visual" && s.workerIntent === "delete")
    showPane(v, cx, "delete");
  s.workerIntent = null;
  if (s.openBasics && next === "visual") d.visual.pane = "basics";
  if (d.visual.index < form.stages.length) s.stageIndex = d.visual.index;
  s.openBasics = false;
}

function openVisual(v, cx, index) {
  const s = v.state,
    d = v.factoryEdit;
  s.notice = "";
  d.status = "";
  d.visual = visualState(v, d.form, index ?? 0);
  restoreDestination(v);
  visualIntents(v, cx, d.form, "visual");
  cx.notify();
}

function visualReply(v, cx, request, result) {
  const s = v.state,
    d = v.factoryEdit;
  const { next, fromPreview } = request;
  if (fromPreview && !d.visual?.preview) return;
  if (result.diagnostic) {
    s.workerIntent = null;
    if (d.visual) s.fullSource = false;
  }
  const { changes, skills } = visualChanges(d.visual);
  if (
    (d.visual?.preview &&
      JSON.stringify(workflowPreview(d.visual)) !==
        JSON.stringify(request.workflow)) ||
    JSON.stringify(request.edits) !== JSON.stringify(draftInput(d).edits) ||
    JSON.stringify(changes) !== JSON.stringify(request.changes) ||
    JSON.stringify(skills) !== JSON.stringify(request.skills)
  ) {
    s.notice = "The draft changed during validation. Try again.";
    return;
  }
  if (result.diagnostic) {
    s.openBasics = false;
    if (d.visual) {
      const issue = result.diagnostic;
      s.notice = issue.file + " · " + issue.field + " · " + issue.message;
    } else d.diagnostic = result.diagnostic;
    return;
  }
  let index = d.visual?.index ?? s.visualIndex ?? 0;
  const op = request.workflow;
  const replacing = d.visual?.preview?.replacing;
  const undo =
    op?.kind === "insert"
      ? { form: d.visual.form, index, edits: request.edits, changes, skills }
      : null;
  if (op) {
    if (
      ["insert", "create", "assign", "moveAfter", "routes", "gates"].includes(
        op.kind,
      )
    )
      index = result.form.stages.findIndex(
        (stage) => stage.name === (op.kind === "insert" ? op.name : op.stage),
      );
    if (op.kind === "remove")
      index = Math.max(
        0,
        d.visual.form.stages.findIndex((stage) => stage.name === op.stage) - 1,
      );
    s.modelPicker = null;
  }
  if (result.edits) mergeEdits(d, result.edits);
  d.formKey = editsKey(d);
  d.diagnostic = null;
  d.status = "";
  if (next === "yaml") rawView(v, cx, result.form);
  else {
    d.visual = visualState(v, result.form, index);
    if (op?.kind === "newWorker" || op?.kind === "deleteWorker") {
      s.worker =
        op.kind === "newWorker"
          ? op.name
          : (op.worker ?? result.form.workers[0].name);
      s.factorySection = "Workers";
    } else if (op) s.factorySection = "Workflow";
    restoreDestination(v);
    if (op?.kind === "newWorker" && replacing) {
      s.worker = replacing;
      d.visual.pane = "delete";
      d.visual.replacement = op.name;
    }
    visualIntents(v, cx, result.form, next);
  }
  if (op) {
    s.stageIndex = index;
    if (undo) {
      d.visual.added = op.name;
      d.visual.undo = undo;
    }
    s.notice = "";
    s.nextEditorAction = "save";
    return;
  }
  d.savedKey = saveKey(d);
  if (next === "review" || next === "changes") s.nextEditorAction = next;
}

export function editableGraph(s) {
  const b = s.data?.graph;
  return (
    s.page === "Blueprint" &&
    !s.source &&
    ((b?.ready && b.stages?.[0]?.promptSource) ||
      (b?.inspection &&
        (!s.data.factoryDraft || s.data.factoryDraft.source === b.revision))) &&
    (!s.revision || s.revision === b.revision) &&
    (b.inspection ||
      !s.data.activeRevision ||
      (!s.revision && s.data.activeRevision === b.revision))
  );
}

function outdated(v) {
  const d = v.factoryEdit,
    data = v.state.data;
  return !!(
    d &&
    !d.token &&
    !d.saving &&
    !unsaved(d) &&
    (d.source !== data.graph?.revision || data.factoryDraft)
  );
}

export function enterCached(v, cx) {
  const s = v.state;
  if (
    !s.online ||
    s.editing ||
    !s.data?.activeRevision ||
    !editableGraph(s) ||
    outdated(v) ||
    !(v.factoryEdit || draftReady(s))
  )
    return false;
  s.entered = { yaml: s.openYaml };
  enterFactory(v, cx);
  cx.notify();
  return s.editing;
}

export function reopenStale(v) {
  const s = v.state,
    entered = s.entered;
  s.entered = null;
  if (
    !entered ||
    !s.editing ||
    s.picker ||
    s.factoryReview ||
    v.factoryEdit?.visual?.preview ||
    v.factoryEdit?.validating ||
    !outdated(v)
  )
    return;
  v.factoryEdit = null;
  s.editing = false;
  s.openYaml = entered.yaml;
}

export function enterFactory(v, cx, draft) {
  const s = v.state;
  if (s.editing || s.factoryReview || s.picker || !editableGraph(s)) return;
  if (outdated(v)) v.factoryEdit = null;
  if (!v.factoryEdit) draft ??= takeDraft(s);
  const inspection = s.data.graph.inspection;
  if (inspection) s.fullSource = true;
  const yaml = inspection || s.openYaml || s.factorySection === "Automations";
  if (s.factorySection === "Automations" && v.factoryEdit) {
    v.factoryEdit.automation = {};
    if (v.factoryEdit.visual && !v.factoryEdit.diagnostic)
      v.factoryEdit.visual.pane = "automations";
    prepareAutomation(v);
  }
  s.openYaml = false;
  openEditor(
    v,
    cx,
    yaml
      ? ((inspection
          ? s.data.graph.diagnostics.find((i) => i.severity === "error")?.file
          : null) ?? "factory.yaml")
      : null,
    yaml ? undefined : (s.stageIndex ?? 0),
    draft,
  );
}

export function openEditor(v, cx, file, index, draft) {
  const s = v.state;
  if (s.pending || s.picker || !s.data?.graph || v.sync(cx)) return;
  if (v.factoryEdit?.validating) {
    v.factoryEdit.reopen = [file, index];
    return;
  }
  if (!editableGraph(s) || (s.editing && v.factoryEdit?.visual?.preview))
    return;
  if (v.factoryEdit?.saving) {
    s.editing = true;
    v.factoryEdit.after = (c) => openEditor(v, c, file, index);
    return;
  }
  if (s.editing && flushDraft(v, cx, (c) => openEditor(v, c, file, index)))
    return;
  s.requestedFile = file;
  s.visualIndex = index;
  if (v.factoryEdit) {
    s.editing = true;
    s.factoryReview = null;
    if (v.factoryEdit.diagnostic) {
      s.openBasics = false;
      if (!v.factoryEdit.visual && index === undefined && file)
        return select(
          v,
          cx,
          v.factoryEdit.files.find((f) => f.path === file),
        );
      if (!!v.factoryEdit.visual === (index !== undefined)) return cx.notify();
      s.notice = v.factoryEdit.visual
        ? "Fix the highlighted issue before opening Source."
        : "Fix the file error before opening Visual.";
      cx.notify();
      return;
    }
    if (index !== undefined) {
      const d = v.factoryEdit;
      if (!d.visual)
        return d.form && d.formKey === editsKey(d)
          ? openVisual(v, cx, index)
          : applyVisual(v, cx, "visual");
      v.factoryEdit.visual.index = index;
      if (!s.factorySection && s.data.activeRevision)
        v.factoryEdit.visual.pane = null;
      restoreDestination(v);
    } else if (v.factoryEdit.visual) return applyVisual(v, cx, "yaml");
    if (file)
      select(
        v,
        cx,
        v.factoryEdit.files.find((f) => f.path === file),
      );
    cx.notify();
    return;
  }
  const request = {
    command: "openFactoryDraft",
    source: s.data.graph.revision,
  };
  if (draft) return editorReply(v, cx, request, draft);
  v.submit(cx, request);
}

export function editorAction(v, cx, action, revision) {
  const s = v.state,
    draft = v.factoryEdit;
  if (!controls(v) || s.picker || draft?.validating || v.sync(cx)) return;
  if (
    s.editing &&
    draft?.visual?.preview &&
    !["save", "workflow"].includes(action)
  )
    return;
  if (hasConflict(v) && action !== "revision") {
    draft.keepLocal = false;
    s.factoryReview = null;
    cx.notify();
    return;
  }
  if (automationSection(v) && draft?.automation?.panel && action === "review")
    return;
  if (action === "workflow") {
    if (!s.editing || s.factoryReview || !draft?.visual) return;
    const editor = draft.visual;
    const preview = editor.preview;
    if (
      flushDraft(v, cx, (c) => {
        if (draft.visual === editor && editor.preview === preview)
          editorAction(v, c, action, revision);
      })
    )
      return;
    if (draft.failure || draft.diagnostic) return;
    if (revision.kind === "undo") {
      const undo = editor.undo;
      if (undo && !visualDirty(editor)) {
        mergeEdits(draft, undo.edits);
        draft.formKey = null;
        draft.visual = visualState(v, undo.form, undo.index, undo);
        s.stageIndex = undo.index;
        s.modelPicker = null;
        draft.status = "";
        flushDraft(v, cx);
        return cx.notify();
      }
      return applyVisual(v, cx, action, {
        kind: "remove",
        stage: revision.stage,
      });
    }
    return applyVisual(v, cx, action, revision);
  }
  if (action === "decision" || action === "disk") {
    const { activeRevision: base, generation } = s.data;
    v.submit(cx, {
      command: "reviewFactory",
      mode: action,
      base,
      source: base,
      generation,
      edits: [],
      token: null,
      ...(action === "decision" ? { decision: revision } : {}),
    });
    return;
  }
  if (action === "revision") {
    v.submit(cx, {
      command: "reviewFactory",
      mode: "revision",
      source: revision,
      base: s.data.activeRevision,
      generation: s.data.generation,
      token: null,
      edits: [],
    });
    return;
  }
  if (action === "activate" || action === "saveOnly") {
    const r = s.factoryReview;
    if (!r) return;
    const input = r.input;
    if (
      input.base !== s.data.activeRevision ||
      input.generation !== s.data.generation ||
      (input.mode === "edit" &&
        (!draft ||
          JSON.stringify(input.edits) !==
            JSON.stringify(draftInput(draft).edits)))
    ) {
      s.notice = "The draft or factory changed. Review again.";
      s.factoryReview = null;
      cx.notify();
      return;
    }
    v.submit(cx, {
      ...input,
      command: "activateFactory",
      ...(action === "saveOnly" ? { saveOnly: true } : {}),
      comparison: r.comparison,
      candidate: r.candidate,
    });
    return;
  }
  if (!draft || !s.editing || s.factoryReview) return;
  if (action === "save") {
    flushDraft(v, cx);
    return;
  }
  if (
    (action === "review" || action === "changes") &&
    flushDraft(v, cx, (c) => editorAction(v, c, action))
  )
    return;
  if (action === "discard") {
    if (draft.saving) return;
    if (!draft.confirm) {
      draft.confirm = true;
      cx.notify();
      return;
    }
    if (draft.token)
      return v.submit(cx, {
        command: "discardFactoryDraft",
        token: draft.token,
      });
    v.factoryEdit = null;
    s.editing = false;
    s.notice = "";
    enterFactory(v, cx);
    return;
  }
  draft.confirm = false;
  if (draft.diagnostic) return;
  if (
    action === "visual" ||
    action === "yaml" ||
    visualDirty(draft.visual) ||
    (action === "review" && !s.data.activeRevision && !draft.visual)
  )
    return applyVisual(v, cx, action);
  s.reviewIntent = action;
  const input = draftInput(draft);

  v.submit(cx, {
    command: "reviewFactory",
    mode: "edit",
    base: s.data.activeRevision,
    generation: s.data.generation,
    ...(!s.data.activeRevision && draft.destination
      ? { destination: draft.destination }
      : {}),
    ...input,
  });
}

export function editorReply(v, cx, request, result) {
  const s = v.state;
  const { command } = request;
  if (command === "visualFactory") {
    visualReply(v, cx, request, result);
    return true;
  }
  if (
    command === "mcpAdd" ||
    command === "mcpAttach" ||
    command === "mcpRemove"
  ) {
    const d = v.factoryEdit;
    if (!d) return true;
    if (result.edits) mergeEdits(d, result.edits);
    if (result.diagnostic) {
      const issue = result.diagnostic;
      s.notice = issue.file + " · " + issue.field + " · " + issue.message;
      if (!result.form) return true;
    }
    d.formKey = editsKey(d);
    d.diagnostic = null;
    d.visual = visualState(v, result.form, d.visual?.index ?? 0);
    restoreDestination(v);
    if (command === "mcpAdd") s.mcpServer = s.mcpAdd?.draft?.name ?? null;
    if (command === "mcpRemove" && request.everywhere) s.mcpServer = null;
    s.mcpAdd = null;
    s.nextEditorAction = "save";
    return true;
  }
  if (command === "mcpHarnesses" || command === "mcpProbe") {
    mcpReply(v, request, result);
    return true;
  }
  if (command === "openFactoryDraft") {
    if (result.projectId !== s.data.projectId)
      throw Error("The factory checkout changed.");
    const files = result.files;
    v.factoryEdit = {
      source: result.source,
      token: result.token,
      destination: !s.data.activeRevision && result.destination,
      files,
      form: result.form,
    };
    mergeEdits(v.factoryEdit, result.edits);
    v.factoryEdit.formKey = result.form ? editsKey(v.factoryEdit) : null;
    s.data.factoryDraft = result.token
      ? { source: result.source, token: result.token }
      : null;
    s.editing = true;
    if (
      !result.form &&
      result.diagnostic &&
      result.source !== s.data.activeRevision
    )
      s.fullSource = true;
    rawView(v, cx);
    const d = v.factoryEdit;
    const pending = result.unfinished;
    d.diagnostic = pending?.diagnostic ?? result.diagnostic;
    if (result.form && (pending || s.visualIndex !== undefined)) {
      d.visual = visualState(
        v,
        result.form,
        pending?.index ?? s.visualIndex,
        pending,
      );
      if (!pending) restoreDestination(v);
      if (d.visual.index < result.form.stages.length)
        s.stageIndex = d.visual.index;
    }
    if (automationSection(v)) prepareAutomation(v);
    d.savedKey = saveKey(d);
    d.savedDiagnostic = d.diagnostic;
    return true;
  }
  if (command === "discardFactoryDraft" || command === "activateFactory") {
    s.fullSource = false;
    s.factorySection = null;
    if (request.mode !== "revision") v.factoryEdit = null;
    s.editing = false;
    s.factoryReview = null;
    s.source = null;
    s.revision = null;
    if (result.kind !== "approve" || request.mode !== "decision")
      s.page = command === "activateFactory" ? "Revisions" : "Blueprint";
    return false;
  }
  if (command !== "reviewFactory") return false;
  const { mode, source, base, generation, token, edits } = request;
  if (request.resolution && result.diagnostic) {
    s.factoryReview = null;
    s.notice = "Those choices cannot be combined. " + result.diagnostic.message;
    return true;
  }
  if (mode === "edit") {
    const draft = v.factoryEdit;
    if (
      visualDirty(draft.visual) ||
      JSON.stringify(edits) !== JSON.stringify(draftInput(draft).edits)
    ) {
      s.notice = "The draft changed. Review again.";
      return true;
    }
    draft.diagnostic = result.diagnostic;
    draft.status = "";
    if (result.diagnostic) return true;
    draft.status = "Valid configuration";
  }
  if (result.diagnostic) {
    s.notice = result.diagnostic.file + " · " + result.diagnostic.message;
    return true;
  }
  if (
    mode === "edit" &&
    !result.repository?.conflicts.length &&
    !request.resolution &&
    s.reviewIntent === "changes" &&
    v.factoryEdit.visual
  ) {
    const e = v.factoryEdit.visual;
    e.diff = result.changes;
    showPane(v, cx, "changes");
    return true;
  }
  if (
    !result.blocked &&
    !result.repository?.conflicts.length &&
    !result.changes.length &&
    base
  ) {
    s.factoryReview = null;
    if (mode === "edit") v.factoryEdit.status = "Valid · No changes";
    else s.notice = "This factory is already active.";
    return true;
  }
  s.factoryReview = {
    ...result,
    input: {
      mode,
      source,
      base,
      generation,
      token,
      edits,
      ...(request.destination ? { destination: request.destination } : {}),
      ...(request.resolution ? { resolution: request.resolution } : {}),
      ...(request.decision ? { decision: request.decision } : {}),
    },
  };
  return true;
}

function sourceProblems(d, file) {
  if (!file.pendingCheck) checkNow(file);
  const issues =
    file.current !== null && file.issues?.length
      ? file.issues.map((p) => ({ ...p, file: file.path }))
      : d.diagnostic &&
          !["unsupported", "unresolved"].includes(d.diagnostic.code)
        ? [{ ...d.diagnostic, line: d.diagnostic.line ?? 1 }]
        : [];
  if (!file.scope || !issues.length) return issues;
  const visible = file.editor.value();
  const count =
    visible.split("\n").length -
    (file.scope.suffix && visible.endsWith("\n") ? 1 : 0);
  return issues.map((p) => {
    if (p.file !== file.path) return p;
    const line = p.line - file.scope.offset;
    return line > 0 && line <= count ? { ...p, line } : { ...p, outside: true };
  });
}

function fileHeading(file, controls, full, data) {
  const folder = data.repository?.directory;
  const root = data.root === "/" ? "/" : data.root + "/";
  const relative =
    folder && data.root && folder.startsWith(root)
      ? folder.slice(root.length) + "/"
      : "";
  const line = row().gap(12).flex_nowrap().flex_1();
  if (full)
    line.child(
      icon(file.path.endsWith(".md") ? "file" : "yaml", theme().accent, 16),
    );
  const name = text(
    relative + file.path,
    full ? theme().foreground : theme().muted,
    full ? 13 : 12,
  )
    .font_family("Menlo")
    .truncate()
    .tooltip(folder ? folder + "/" + file.path : file.path);
  line.child(name);
  if (controls) line.child(controls);
  return line;
}
function inlineAttemptsIssue(v) {
  const { visual: e, diagnostic } = v.factoryEdit;
  if (!e || e.preview || !diagnostic) return false;
  const visible =
    e.pane === "basics" ||
    e.pane === "rework" ||
    (e.index === e.form.stages.length + 1 && sectionOf(v) === "Settings");
  return (
    visible &&
    invalidAttempts(e.inputs.attempts) &&
    (diagnostic.field === "/x-herdr/maxAttempts" ||
      diagnostic.message === "Enter a number for maxAttempts.")
  );
}

export function factoryEditor(v, body, toolbar) {
  const s = v.state,
    d = v.factoryEdit,
    r = s.factoryReview,
    t = theme();
  if (r && !r.base && d?.visual) {
    setupSummary(v, body);
    if (
      r.modelPlan &&
      (s.catalog?.source !== "bundled" ||
        planIssues(s.catalog, r.modelPlan, false).length)
    )
      modelSummary(v, body, r.modelPlan);
    if (r.changes.length)
      body.child(
        heading(
          r.destination
            ? "Changes to the starter"
            : "Changes to the repository",
        ),
      );
    for (const change of r.changes) {
      body.child(path(change.kind + " · " + change.path, v.narrow));
      if (change.patch)
        body.child(
          diffText("setup-" + r.candidate + "-" + change.path, change.patch),
        );
    }
    return;
  }
  if (r) return reviewChanges(v, body, r);
  if (showingConflict(v))
    return draftConflict(v, body, draftInput(d).edits, visualChanges(d.visual));
  const file = d.file;
  const editingBasics = !s.data.activeRevision && d.visual?.pane === "basics";
  const automated = automationSection(v);
  const hidden =
    d.visual || (automated && (!d.automation?.source || d.automation.panel));
  const problems = hidden ? [] : sourceProblems(d, file);
  const info = hidden ? null : diagnostics(v, file, problems, select);
  if (!editingBasics && !automated) {
    const head = editorHeading(v, info, toolbar);
    if (head) body.child(head);
  }
  repositoryNotice(v, body, d, !!visualAutomation(v));
  if (
    s.data.activeRevision &&
    s.data.activeRevision !== d.source &&
    s.data.repository?.saved !== d.source
  )
    body.child(
      text(
        "This draft starts from an older revision. Review all differences against the active factory.",
        t.blocked,
      ),
    );
  if (hasConflict(v))
    body.child(
      row()
        .child(text("The saved draft changed elsewhere.", t.blocked))
        .child(
          s.data.activeRevision
            ? button("inspect-conflict", "Inspect local edits", (cx) => {
                d.keepLocal = false;
                cx.notify();
              })
            : replaceDraft(v),
        ),
    );
  if (d.failure && !hasConflict(v))
    body.child(
      row()
        .child(text(d.failure, t.blocked))
        .child(
          button(
            "retry-save",
            "Retry save",
            (cx) => flushDraft(v, cx),
            "",
            s.pending || d.saving,
          ),
        ),
    );
  if (d.visual && d.diagnostic && !inlineAttemptsIssue(v))
    body.child(
      text(
        [d.diagnostic.field, d.diagnostic.message].filter(Boolean).join(" · "),
        t.blocked,
      ),
    );
  if (automated && !automationView(v, body, toolbar, select)) return;
  if (editingBasics) return basics(v, body, !controls(v));
  if (d.visual?.pane === "changes") return yamlChanges(v, body);
  if (d.visual) return visualEditor(v, body);

  const stages = d.form?.stages ?? [];
  const index = stages.findIndex((stage) => stage.promptFile === file.path);
  const actions = row();
  if (index >= 0 && !s.fullSource)
    actions.child(
      link(
        "return-to-stage",
        stageTitle(stages, index),
        (cx) => v.editFactory(cx, null, index),
        "visual",
        s.pending || !!d.diagnostic,
      ),
    );
  actions.child(
    button(
      "revert-file",
      file.scope ? "Revert section" : "Revert file",
      (cx) => {
        if (!file.scope) file.current = file.content;
        file.editor.set_value(file.scope?.original ?? file.content ?? "");
        if (file.content === null && automated) {
          d.automation = {};
          prepareAutomation(v);
        } else if (file.content === null)
          select(
            v,
            cx,
            d.files.find((f) => f.path === "factory.yaml"),
          );
        d.status = "";
        d.diagnostic = d.savedDiagnostic;
        cx.notify();
      },
      "link",
      s.pending ||
        (file.scope
          ? file.editor.value() === file.scope.original
          : value(file) === file.content),
    ),
  );
  if (s.fullSource) actions.child(sourceSelector(v));
  const pane = stack()
    .gap(10)
    .child(
      row()
        .min_h(32)
        .flex_none()
        .justify_between()
        .child(
          fileHeading(file, toolbar && info.controls, s.fullSource, s.data),
        )
        .child(actions),
    )
    .child(rule());
  if (s.factorySection === "Skills" && !s.fullSource && file.current !== null) {
    const local = /^workers\/([^/]+)\/(skills\/[^/]+\/SKILL\.md)$/.exec(
      file.path,
    );
    const shared =
      local && d.files.find((f) => f.path === local[2] && f.current !== null);
    if (shared)
      pane.child(
        row()
          .justify_between()
          .child(
            note(
              displayName(local[1]) + " override · Applies only to this worker",
            ).flex_1(),
          )
          .child(
            link(
              "source-view-shared",
              "View shared",
              (cx) => {
                s.skill = shared.path;
                v.editFactory(cx, shared.path);
              },
              null,
              s.pending,
            ),
          ),
      );
  }
  if (file.current === null)
    pane.child(note("Removed from this draft. Revert the file to restore it."));
  else pane.child(sourceEditor(v, file, info));
  if (file.scope?.section === "Settings")
    pane.child(
      row()
        .justify_between()
        .child(note("The blueprint is in Workflow."))
        .child(
          link(
            "open-workflow",
            "Open workflow  ↗",
            (cx) => factoryDestination(v, cx, "Workflow"),
            "visual",
            s.pending,
          ),
        ),
    );
  body.child(pane.flex_1().min_h(0).overflow_hidden());
}

export function editorFooter(v) {
  const s = v.state,
    d = v.factoryEdit,
    r = s.factoryReview;
  const locked = !controls(v);
  const action = (title, id, style = "", disabled = false) =>
    button(
      "draft-" + id,
      title,
      (cx) => v.factoryAction(cx, id),
      style,
      locked || disabled,
    );
  const setup = !s.data.activeRevision;
  const footer = row()
    .justify_between()
    .flex_none()
    .px(setup ? 0 : 16)
    .py(setup ? 10 : 12)
    .bg(setup ? theme().surface : theme().chrome);
  if (!setup) footer.min_h(58).border_t_1().border_color(theme().border);
  const wrap = () =>
    setup
      ? stack().px(inset(v)).pb(12).gap(0).child(rule()).child(footer)
      : footer;
  if (r && !r.base) {
    footer
      .child(
        link(
          "exit-draft",
          "←  Back to workflow",
          (cx) => v.back(cx),
          null,
          s.pending,
          theme().foreground,
        ),
      )
      .child(
        primary(
          "use-factory",
          r.destination
            ? "Create and use factory"
            : r.changes.length
              ? "Save & activate"
              : "Use this factory",
          (cx) => {
            if (r.destination || r.changes.length)
              return v.factoryAction(cx, "activate");
            v.bindBlueprint(cx, r.candidate);
          },
          locked ||
            s.loading ||
            (!r.destination &&
              !r.changes.length &&
              (!!d.token || d.source !== r.candidate)),
        ),
      );
    return wrap();
  }
  if (r) return repositoryFooter(v, r, action);
  if (showingConflict(v))
    return workFooter(
      v,
      note("Draft changed elsewhere"),
      row().child(action("Review changes", "review", "primary", true)),
    );
  if (automationSection(v) && d.automation?.panel) return automationFooter(v);
  if (d.confirm)
    return footer
      .child(text("Discard all draft edits?", theme().blocked))
      .child(
        row()
          .child(
            button("keep-draft", "Keep editing", (cx) => {
              d.confirm = false;
              cx.notify();
            }),
          )
          .child(action("Discard draft", "discard", "danger")),
      );
  const dirty = unsaved(d);
  const sourceVisible =
    !d.visual && (!automationSection(v) || d.automation?.source);
  const hasEdits = dirty || !!d.token || !!d.saving;
  if (
    !setup &&
    !hasEdits &&
    !d.failure &&
    !hasConflict(v) &&
    !s.data.repository?.changed.length
  )
    return null;
  const status = hasConflict(v)
    ? "Local copy"
    : d.failure
      ? "Save failed"
      : d.saving
        ? "Saving…"
        : dirty
          ? "Unsaved changes"
          : d.token
            ? "Draft saved"
            : s.data.activeRevision
              ? "No changes"
              : d.diagnostic
                ? "Source only"
                : "Ready to bind";
  if (setup && d.visual?.preview && (v.compactWorkflow || v.panelHeight < 680))
    return null;
  const preview = !!d.visual?.preview || d.visual?.pane === "delete";
  const automation = visualAutomation(v);
  const needsTrigger = missingTrigger(automation);
  const actions = row().gap(automation ? 8 : 13);
  if (setup) {
    if (d.visual?.pane === "basics")
      return hasEdits
        ? footer
            .px(inset(v))
            .child(note(status))
            .child(action("Discard draft", "discard", "link", !!d.saving))
        : stack();
    footer.child(
      link(
        "back-basics",
        s.lastImport && s.data.graph?.inspection
          ? "←  Back to import"
          : "←  Back to basics",
        (cx) => {
          if (s.lastImport && s.data.graph?.inspection)
            return v.backToImport(cx);
          if (!d.visual) {
            if (s.data.graph?.inspection) return v.setup(cx, null);
            s.openBasics = true;
            v.editFactory(cx, null, s.stageIndex ?? 0);
            return;
          }
          showPane(v, cx, "basics");
        },
        null,
        locked || preview,
        theme().foreground,
      ),
    );
  } else {
    const invalid =
      (d.diagnostic && !inlineAttemptsIssue(v)) ||
      (sourceVisible && d.file?.current !== null && d.file?.issues?.length);
    const count = sourceVisible && d.file?.issues?.length;
    const summary = needsTrigger
      ? "Add a trigger to review changes"
      : invalid
        ? "Fix " +
          (count > 1 ? count + " errors" : "the error") +
          " to review changes"
        : editSummary(
            d.visual?.form ?? d.form,
            draftInput(d).edits,
            visualChanges(d.visual),
          );
    footer.child(note(summary));
  }
  if (!preview && (hasEdits || setup)) {
    actions.child(
      status === "Draft saved" || (setup && !hasEdits && !d.diagnostic)
        ? automation
          ? row()
              .gap(5)
              .flex_nowrap()
              .child(icon("lock", theme().ansi2, 14))
              .child(
                text("Draft saved privately", theme().ansi2, 13).font_medium(),
              )
          : text("✓  Draft saved privately", theme().ansi2, 13)
        : note(status),
    );
    if (
      !hasConflict(v) &&
      hasEdits &&
      (!setup || !d.visual || d.diagnostic || d.failure)
    ) {
      const discard = action("Discard", "discard", "link", !!d.saving);
      if (automation) discard.bg(theme().chrome);
      actions.child(discard);
    }
  }
  actions.child(
    primary(
      "draft-review",
      setup
        ? "Review setup  →"
        : s.data.repository?.changed.length
          ? "Compare changes"
          : "Review changes",
      (cx) => v.factoryAction(cx, "review"),
      locked ||
        needsTrigger ||
        preview ||
        hasConflict(v) ||
        (d.visual && invalidAttempts(d.visual.inputs.attempts)) ||
        (sourceVisible &&
          !!d.file?.issues?.length &&
          d.file.current !== null) ||
        (!setup && !hasEdits && !s.data.repository?.changed.length) ||
        !!d.failure ||
        ((!dirty || s.fullSource) && !!d.diagnostic),
    ).h(setup ? 38 : 34),
  );
  footer.child(actions);
  return wrap();
}
