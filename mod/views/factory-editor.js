import { stageTitle } from "../model.js";
import { basics } from "./setup.js";
import {
  editorHeading,
  setupSummary,
  sourceTree,
  sourceLayout,
  yamlChanges,
} from "./workflow-chrome.js";
import { action as primary, link, inset, rule } from "./workflow-ui.js";
import { showPane, workflowPreview } from "./workflow.js";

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
  visualState,
  visualEditor,
  visualChanges,
  visualDirty,
} from "./visual-editor.js";
import { Editor, EditorState } from "gpui-base";
import { theme } from "herdr";
import {
  button,
  controls,
  heading,
  note,
  path,
  row,
  short,
  stack,
  text,
} from "./shared.js";

// Schema problems for one file, checked locally after a short pause in typing.
// Parsing takes 10-20 ms in Desktop, so it never runs on each keystroke.
const checkDelay = 250;
function checkNow(file) {
  const text = value(file);
  if (text === null || file.checkedText === text) return;
  file.checkedText = text;
  file.problemIndex = undefined;
  file.issues = checkFile(file.path, text);
}

// Desktop reports no event when only the caret moves, so poll its line.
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
  const line = lineAt(file.editor.value(), file.editor.selected_range().start);
  if (line === file.cursorLine) return;
  file.cursorLine = line;
  cx.notify();
}

function select(v, cx, file, line) {
  const draft = v.factoryEdit;
  if (!file || !draft) return;
  draft.file = file;
  v.cursorTimer ??= cx.timer.every(cursorPoll, (cx) => trackCursor(v, cx));
  if (!file.editor) {
    file.editor = EditorState.new({
      language: /\.ya?ml$/i.test(file.path) ? "yaml" : "markdown",
      value: file.current ?? "",
      soft_wrap: true,
      font_size: 13,
      tab_size: 2,
    });
    file.editor.on("change", (_event, cx) => {
      if (draft !== v.factoryEdit) return;
      draft.status = "";
      draft.diagnostic = null;
      draft.confirm = false;
      v.state.notice = "";
      file.pendingCheck?.cancel();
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
    if (f.editor && value(f) !== next) f.editor.set_value(next ?? "");
    f.current = next;
  }
}

function rawView(v, cx, form) {
  const d = v.factoryEdit;
  const stage = d.visual?.index;
  d.form = form ?? d.visual?.form ?? d.form;
  d.visual = null;
  v.state.modelPicker = null;
  const file =
    d.files.find(
      (f) => f.path === v.state.requestedFile && f.current !== null,
    ) ?? d.files.find((f) => f.path === "factory.yaml");
  select(
    v,
    cx,
    file,
    file.path === "factory.yaml" && stage !== undefined
      ? d.form?.stages[stage]?.yamlLine
      : undefined,
  );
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
  s.visualNext = action;
  v.submit(cx, {
    command: "visualFactory",
    ...draftInput(d),
    ...patch,
    ...(workflow ? { workflow } : {}),
  });
}

function visualReply(v, cx, request, result) {
  const s = v.state,
    d = v.factoryEdit;
  const next = s.visualNext;
  s.visualNext = null;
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
  const undo =
    op?.kind === "insert"
      ? { form: d.visual.form, index, edits: request.edits, changes, skills }
      : null;
  if (op) {
    if (op.kind === "insert" || op.kind === "create" || op.kind === "assign")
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
  d.diagnostic = null;
  d.status = "";
  if (next === "yaml") rawView(v, cx, result.form);
  else {
    d.visual = visualState(v, result.form, index);
    if (s.openBasics && next === "visual") d.visual.pane = "basics";
    s.stageIndex = d.visual.index;
    s.openBasics = false;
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
    b?.ready &&
    b.stages?.[0]?.promptSource &&
    (!s.revision || s.revision === b.revision) &&
    (!s.data.activeRevision ||
      (!s.revision && s.data.activeRevision === b.revision))
  );
}

export function enterFactory(v, cx) {
  const s = v.state;
  if (s.editing || s.factoryReview || s.picker || !editableGraph(s)) return;
  const d = v.factoryEdit;
  if (
    d &&
    !d.token &&
    !d.saving &&
    !unsaved(d) &&
    (d.source !== s.data.graph.revision || s.data.factoryDraft)
  )
    v.factoryEdit = null;
  const yaml = s.openYaml;
  s.openYaml = false;
  openEditor(
    v,
    cx,
    yaml ? "factory.yaml" : null,
    yaml ? undefined : (s.stageIndex ?? 0),
  );
}

export function openEditor(v, cx, file, index) {
  const s = v.state;
  if (s.pending || s.picker || !s.data?.graph || v.sync(cx)) return;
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
      if (!!v.factoryEdit.visual === (index !== undefined)) return cx.notify();
      s.notice = v.factoryEdit.visual
        ? "Fix the highlighted issue before opening YAML."
        : "Fix the file error before opening Visual.";
      cx.notify();
      return;
    }
    if (index !== undefined) {
      if (!v.factoryEdit.visual) return applyVisual(v, cx, "visual");
      v.factoryEdit.visual.index = index;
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
  v.submit(cx, { command: "openFactoryDraft", source: s.data.graph.revision });
}

export function editorAction(v, cx, action, revision) {
  const s = v.state,
    draft = v.factoryEdit;
  if (!controls(v) || s.picker || v.sync(cx)) return;
  if (
    s.editing &&
    draft?.visual?.preview &&
    !["save", "workflow"].includes(action)
  )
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
  if (action === "activate") {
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
    ...input,
  });
}

// The snapshot poll never replaces native editors or their undo stacks.
export function editorReply(v, cx, request, result) {
  const s = v.state;
  const { command } = request;
  if (command === "visualFactory") {
    visualReply(v, cx, request, result);
    return true;
  }
  if (command === "openFactoryDraft") {
    if (result.projectId !== s.data.projectId)
      throw Error("The factory checkout changed.");
    const files = result.files;
    v.factoryEdit = {
      source: result.source,
      token: result.token,
      files,
      form: result.form,
    };
    mergeEdits(v.factoryEdit, result.edits);
    s.data.factoryDraft = result.token
      ? { source: result.source, token: result.token }
      : null;
    s.editing = true;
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
      s.stageIndex = d.visual.index;
    }
    d.savedKey = saveKey(d);
    d.savedDiagnostic = d.diagnostic;
    return true;
  }
  if (command === "discardFactoryDraft" || command === "activateFactory") {
    if (request.mode !== "revision") v.factoryEdit = null;
    s.editing = false;
    s.factoryReview = null;
    s.source = null;
    s.revision = null;
    s.page = command === "activateFactory" ? "Revisions" : "Blueprint";
    return false;
  }
  if (command !== "reviewFactory") return false;
  const { mode, source, base, generation, token, edits } = request;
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
  if (mode === "edit" && s.reviewIntent === "changes" && v.factoryEdit.visual) {
    const e = v.factoryEdit.visual;
    e.diff = result.changes;
    showPane(v, cx, "changes");
    return true;
  }
  if (!result.changes.length && base) {
    if (mode === "edit") v.factoryEdit.status = "Valid · No changes";
    else s.notice = "This factory is already active.";
    return true;
  }
  s.factoryReview = {
    ...result,
    input: { mode, source, base, generation, token, edits },
  };
  return true;
}

// Local checks update while typing. Saved diagnostics also cover references
// between files, which the per-file schema check cannot resolve.
function sourceProblems(d, file) {
  if (!file.pendingCheck) checkNow(file);
  if (file.current !== null && file.issues?.length)
    return file.issues.map((p) => ({ ...p, file: file.path }));
  const issue = d.diagnostic;
  return issue ? [{ ...issue, line: issue.line ?? 1 }] : [];
}

// The native editor owns wrapping and scrolling. Map the entire document to
// its right edge so markers stay useful even when a line is out of view.
function problemRuler(lines, problems, current, jump, locked) {
  const t = theme();
  const ruler = stack().relative().w(16).my(8).rounded(4).bg(t.surface);
  const marked = new Set();
  for (const [index, issue] of problems.entries()) {
    if (marked.has(issue.line)) continue;
    marked.add(issue.line);
    const active = problems[current].line === issue.line;
    const hint =
      "Line " +
      issue.line +
      " · " +
      problems
        .filter((p) => p.line === issue.line)
        .map((p) => p.message)
        .join(" ");
    const offset =
      Math.min(issue.line - 1, lines.length - 1) /
      Math.max(1, lines.length - 1);
    ruler.child(
      button(
        "problem-mark-" + issue.line,
        stack()
          .w(14)
          .h(active ? 5 : 3)
          .rounded(2)
          .bg(t.blocked),
        jump(index),
        "link",
        locked,
      )
        .absolute()
        .top(100 * offset + "%")
        .mt(-7)
        .w(16)
        .h(14)
        .px(0)
        .bg("#00000000")
        .tooltip(hint)
        .accessibility_label(hint),
    );
  }
  return ruler;
}

function problemControls(v, file, problems) {
  const t = theme();
  const atCaret = (p) => p.file === file.path && p.line === file.cursorLine;
  const selected = file.problemIndex;
  const current =
    problems[selected] && atCaret(problems[selected])
      ? selected
      : Math.max(0, problems.findIndex(atCaret));
  const issue = problems[current];
  const other = issue.file !== file.path;
  const jump = (i) => (cx) => {
    const index = (i + problems.length) % problems.length;
    const target = problems[index];
    const destination = v.factoryEdit.files.find((f) => f.path === target.file);
    if (!destination) return;
    destination.problemIndex = index;
    select(v, cx, destination, target.line);
  };
  const field = issue.field?.split("/").at(-1);
  const message = [
    other && issue.file,
    "Line " + issue.line,
    field,
    issue.message,
  ]
    .filter(Boolean)
    .join(" · ");
  const locked = v.state.pending;
  const lines =
    other || file.current === null ? null : file.checkedText.split("\n");
  const source = lines?.[issue.line - 1]?.trim();
  const detail = row().flex_nowrap().flex_1().gap(9);
  if (source)
    detail.child(
      text(issue.line + "  " + source, t.blocked, 12)
        .font_family("Menlo")
        .max_w("46%")
        .truncate(),
    );
  detail.child(
    text(source ? issue.message : message, t.foreground, 12)
      .flex_1()
      .truncate(),
  );
  const line = row()
    .flex_nowrap()
    .gap(4)
    .flex_none()
    .bg(t.blocked.slice(0, 7) + "14")
    .border_l_2()
    .border_color(t.blocked)
    .pl(9)
    .rounded(4)
    .child(
      button("problem-open", detail, jump(current), "link", locked)
        .px(0)
        .bg("#00000000")
        .flex_1()
        .min_w(0)
        .justify_start()
        .tooltip(message)
        .accessibility_label(message),
    );
  if (problems.length > 1)
    line
      .child(note(current + 1 + " of " + problems.length))
      .child(
        button("problem-previous", "‹", jump(current - 1), "link", locked)
          .bg("#00000000")
          .tooltip("Previous problem"),
      )
      .child(
        button("problem-next", "›", jump(current + 1), "link", locked)
          .bg("#00000000")
          .tooltip("Next problem"),
      );
  return {
    line,
    jump: jump(current),
    ruler: lines && problemRuler(lines, problems, current, jump, locked),
  };
}

export function factoryEditor(v, body) {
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
    if (r.changes.length) body.child(heading("Changes to the starter"));
    for (const change of r.changes) {
      body.child(path(change.kind + " · " + change.path, v.narrow));
      if (change.patch)
        body.child(
          diffText("setup-" + r.candidate + "-" + change.path, change.patch),
        );
    }
    return;
  }
  if (r) {
    const restore = r.kind === "restore";
    body.child(
      heading(
        restore ? "Restore a previous factory" : "Review factory changes",
      ),
    );
    body.child(
      text(
        (r.base ? "Active " + short(r.base) : "Initial setup") +
          "  →  " +
          short(r.candidate) +
          "    ·    " +
          r.changes.length +
          " file" +
          (r.changes.length === 1 ? "" : "s"),
      ),
    );
    body.child(note("Validation passed. Existing runs keep their revisions."));
    if (r.modelPlan) modelSummary(v, body, r.modelPlan);
    if (s.data.scheduleCounts?.total)
      body.child(
        text(
          "Schedules pinned to the current generation will stop dispatching. Review them after activation.",
          t.blocked,
        ),
      );
    for (const change of r.changes) {
      body.child(path(change.kind + " · " + change.path, v.narrow));
      if (change.patch)
        body.child(
          diffText("factory-" + r.candidate + "-" + change.path, change.patch),
        );
    }
    return;
  }
  const file = d.file;
  const editingBasics = !s.data.activeRevision && d.visual?.pane === "basics";
  const problems = d.visual ? [] : sourceProblems(d, file);
  const problem = problems.length ? problemControls(v, file, problems) : null;
  if (!editingBasics) body.child(editorHeading(v, problems, problem?.jump));
  if (s.data.activeRevision && s.data.activeRevision !== d.source)
    body.child(
      text(
        "This draft starts from an older revision. Review all differences against the active factory.",
        t.blocked,
      ),
    );
  if (!d.saving && (s.data.factoryDraft?.token ?? null) !== d.token)
    body.child(
      row()
        .child(text("A different draft was saved.", t.blocked))
        .child(
          button(
            "reload-draft",
            "Replace local edits with saved copy",
            (cx) => {
              v.submit(cx, {
                command: "openFactoryDraft",
                source: s.data.activeRevision ?? d.source,
              });
            },
            "danger",
            !controls(v),
          ),
        ),
    );
  if (d.failure)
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
  if (d.visual && d.diagnostic)
    body.child(
      text(
        [d.diagnostic.field, d.diagnostic.message].filter(Boolean).join(" · "),
        t.blocked,
      ),
    );
  if (editingBasics) return basics(v, body, !controls(v));
  if (d.visual?.pane === "changes") return yamlChanges(v, body);
  if (d.visual) return visualEditor(v, body);
  const nav = sourceTree(v, file.path, (cx, f) => select(v, cx, f));
  const stages = d.form?.stages ?? [];
  const index = stages.findIndex((stage) => stage.promptFile === file.path);
  const actions = row();
  if (index >= 0)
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
      "Revert file",
      (cx) => {
        file.current = file.content;
        file.editor.set_value(file.content ?? "");
        if (file.content === null)
          select(
            v,
            cx,
            d.files.find((f) => f.path === "factory.yaml"),
          );
        d.status = "";
        d.diagnostic = null;
        cx.notify();
      },
      "link",
      s.pending || value(file) === file.content,
    ),
  );
  const pane = stack()
    .gap(6)
    .child(
      row()
        .flex_none()
        .justify_between()
        .child(
          text(file.path, t.foreground, 13)
            .font_family("Menlo")
            .flex_1()
            .truncate(),
        )
        .child(actions),
    )
    .child(rule());
  if (file.current === null)
    pane.child(note("Removed from this draft. Revert the file to restore it."));
  else {
    const editor = row()
      .items_stretch()
      .flex_nowrap()
      .min_h(0)
      .flex_1()
      .gap(2)
      .child(
        Editor.new(file.editor)
          .min_w(0)
          .min_h(0)
          .flex_1()
          .rounded(8)
          .bg(t.background),
      );
    if (problem?.ruler) editor.child(problem.ruler);
    pane.child(editor);
  }
  if (problem) pane.child(problem.line);
  body.child(sourceLayout(v, nav, pane));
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
    .px(setup ? 0 : 15)
    .py(10)
    .bg(setup ? theme().surface : theme().chrome);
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
          "Use this factory",
          (cx) => {
            if (r.changes.length) return v.factoryAction(cx, "activate");
            v.bindBlueprint(cx, r.candidate);
          },
          locked ||
            s.loading ||
            (!r.changes.length && (!!d.token || d.source !== r.candidate)),
        ),
      );
    return wrap();
  }
  if (r) {
    const cancel = button(
      "exit-draft",
      s.editing ? "Continue editing" : "Cancel",
      (cx) => v.back(cx),
      "",
      s.pending,
    );
    return footer
      .child(cancel)
      .child(note(r.base ? "Future runs only" : "First binding"))
      .child(
        action(
          r.kind === "restore"
            ? "Restore revision"
            : r.base
              ? "Activate revision"
              : "Bind revision",
          "activate",
          "primary",
        ),
      );
  }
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
  const hasEdits = dirty || !!d.token || !!d.saving;
  const status = d.failure
    ? "Save failed"
    : d.saving
      ? "Saving…"
      : dirty
        ? "Unsaved changes"
        : d.diagnostic
          ? "Draft saved · Fix errors"
          : d.token
            ? "Draft saved"
            : s.data.activeRevision
              ? "No changes"
              : "Ready to bind";
  const preview = !!d.visual?.preview;
  const actions = row().gap(13);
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
        "←  Back to basics",
        (cx) => {
          if (!d.visual) {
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
    const changes = visualChanges(d.visual);
    const keys = Object.keys(changes.changes);
    const edits = draftInput(d).edits;
    const promptOnly =
      !changes.skills.length &&
      ((keys.length === 1 && keys[0].endsWith(".prompt") && !edits.length) ||
        (!keys.length &&
          edits.length === 1 &&
          d.form?.stages?.some((stage) => stage.promptFile === edits[0].path)));
    const summary = hasEdits
      ? (promptOnly ? "1 prompt changed" : "Draft changes") +
        "  ·  Future runs only"
      : "No changes";
    footer.child(note(summary));
  }
  if (!preview && (hasEdits || setup)) {
    actions.child(
      (status === "Draft saved" || (setup && !hasEdits)) && !d.diagnostic
        ? text("✓  Draft saved", theme().ansi2, 13)
        : note(status),
    );
    if (hasEdits && (!setup || !d.visual || d.diagnostic || d.failure))
      actions.child(action("Discard", "discard", "link", !!d.saving));
  }
  actions.child(
    primary(
      "draft-review",
      setup ? "Review setup  →" : "Review changes",
      (cx) => v.factoryAction(cx, "review"),
      locked ||
        preview ||
        (!setup && !hasEdits) ||
        !!d.failure ||
        (!dirty && !!d.diagnostic),
    ).h(setup ? 38 : 34),
  );
  footer.child(actions);
  return wrap();
}
