import {
  value,
  draftInput,
  saveKey,
  unsaved,
  flushDraft,
} from "./draft-save.js";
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

function select(v, cx, file, line) {
  const draft = v.factoryEdit;
  if (!file || !draft) return;
  draft.file = file;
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
      cx.notify();
    });
  }
  if (line) {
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

function rawView(v, cx) {
  const d = v.factoryEdit;
  d.visual = null;
  v.state.modelPicker = null;
  const file =
    d.files.find(
      (f) => f.path === v.state.requestedFile && f.current !== null,
    ) ?? d.files.find((f) => f.path === "factory.yaml");
  select(v, cx, file);
}

function applyVisual(v, cx, action) {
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
  v.submit(cx, { command: "visualFactory", ...draftInput(d), ...patch });
}

function visualReply(v, cx, request, result) {
  const s = v.state,
    d = v.factoryEdit;
  const next = s.visualNext;
  s.visualNext = null;
  const { changes, skills } = visualChanges(d.visual);
  if (
    JSON.stringify(request.edits) !== JSON.stringify(draftInput(d).edits) ||
    JSON.stringify(changes) !== JSON.stringify(request.changes) ||
    JSON.stringify(skills) !== JSON.stringify(request.skills)
  ) {
    s.notice = "The draft changed during validation. Try again.";
    return;
  }
  if (result.diagnostic) {
    if (d.visual) {
      const issue = result.diagnostic;
      s.notice = issue.file + " · " + issue.field + " · " + issue.message;
    } else d.diagnostic = result.diagnostic;
    return;
  }
  const index = d.visual?.index ?? s.visualIndex ?? 0;
  if (result.edits) mergeEdits(d, result.edits);
  d.diagnostic = null;
  d.status = "";
  if (next === "yaml") rawView(v, cx);
  else d.visual = visualState(v, result.form, index);
  d.savedKey = saveKey(d);
  if (next === "review") s.nextEditorAction = next;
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
  if (!editableGraph(s)) return;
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
    action === "review" &&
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
  if (action === "visual" || action === "yaml" || visualDirty(draft.visual))
    return applyVisual(v, cx, action);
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
    v.factoryEdit = { source: result.source, token: result.token, files };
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
  if (!result.changes.length) {
    if (mode === "edit") v.factoryEdit.status = "Valid · No changes";
    else s.notice = "This factory is already active.";
    return true;
  }
  s.factoryReview = {
    ...result,
    input: { mode, source, base, generation, token, edits },
  };
  v.factoryDiff.set_value(
    result.changes.map((f) => f.patch || f.kind + " " + f.path).join("\n"),
  );
  return true;
}

export function factoryEditor(v, body) {
  const s = v.state,
    d = v.factoryEdit,
    r = s.factoryReview,
    t = theme();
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
    for (const change of r.changes)
      body.child(path(change.kind + " · " + change.path, v.narrow));
    body.child(
      Editor.new(v.factoryDiff).min_w(0).h(350).rounded(8).bg(t.background),
    );
    return;
  }
  const file = d.file;
  const head = row()
    .justify_between()
    .child(
      heading(
        d.visual?.inputs.name?.value() || s.data.graph?.name || "Factory",
      ),
    )
    .child(
      note(
        (d.source === s.data.activeRevision
          ? d.token || unsaved(d)
            ? "Draft from "
            : "Active · "
          : s.data.activeRevision
            ? "Draft from "
            : "Unbound · ") + short(d.source),
      ),
    );
  body.child(head);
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
  if (d.visual) return visualEditor(v, body);
  const nav = v.narrow ? row() : stack().w(185);
  for (const [i, f] of d.files.entries()) {
    if (f.current === null && f.content === null) continue;
    const title = f.path
      .replace(/^workers\//, "")
      .replace(/\/worker\.md$/, " · worker")
      .replace(/^scorers\//, "")
      .replace(/\/scorer\.md$/, " · scorer")
      .replace(/^stages\//, "");
    nav.child(
      button(
        "draft-file-" + i,
        (value(f) === null ? "− " : value(f) !== f.content ? "• " : "") +
          (title.length > 24 ? "…" + title.slice(-23) : title),
        (cx) => select(v, cx, f),
        f === file ? "selected" : "link",
        s.pending,
      ),
    );
  }
  const pane = stack()
    .flex_1()
    .child(
      row()
        .justify_between()
        .child(path(file.path, v.narrow))
        .child(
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
        ),
    );
  const issue = d.diagnostic;
  if (issue) {
    const target = d.files.find((f) => f.path === issue.file);
    pane.child(text(issue.message, t.blocked)).child(
      row()
        .child(
          button(
            "jump-issue",
            issue.file + " · line " + issue.line,
            (cx) => select(v, cx, target, issue.line),
            "",
            !target || s.pending,
          ),
        )
        .child(note(issue.field)),
    );
  }
  pane.child(
    file.current === null
      ? note("Removed from this draft. Revert the file to restore it.")
      : Editor.new(file.editor).min_w(0).h(365).rounded(8).bg(t.background),
  );
  body.child((v.narrow ? stack() : row().items_start()).child(nav).child(pane));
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
  const footer = row()
    .justify_between()
    .flex_none()
    .px(14)
    .py(10)
    .bg(theme().chrome);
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
  const actions = row();
  if (hasEdits) actions.child(action("Discard", "discard", "link", !!d.saving));
  if (!s.data.activeRevision && !hasEdits)
    actions.child(
      button(
        "bind",
        "Bind revision",
        (cx) => v.bindBlueprint(cx, d.source),
        "primary",
        locked || !s.data.graph?.ready,
      ),
    );
  else
    actions.child(
      action(
        "Review changes",
        "review",
        "primary",
        !hasEdits || !!d.failure || (!dirty && !!d.diagnostic),
      ),
    );
  return footer.child(note(status)).child(actions);
}
