import { theme } from "herdr";
import {
  button,
  controls,
  heading,
  icon,
  note,
  notice,
  path,
  row,
  short,
  stack,
  text,
} from "./shared.js";
import { coloredRows } from "./diff.js";
import { changedRows } from "./diff-model.js";
import { workFooter } from "./work-ui.js";

export function repositoryNotice(v, body, draft, compact = false) {
  const repo = v.state.data.repository;
  if (!repo) return;
  if (repo.changed.length) {
    const deleted = repo.deleted.length;
    const message =
      (deleted
        ? repo.deleted.join(", ") + " deleted on disk"
        : repo.changed.join(", ") + " changed on disk") +
      ". Compare before saving.";
    body.child(
      compact
        ? row()
            .gap(7)
            .flex_nowrap()
            .child(icon("warning", theme().ansi3, 14))
            .child(text(message, theme().ansi3, 12).flex_1())
        : notice(message, "warning"),
    );
  } else if (repo.issue) body.child(notice(repo.issue, "warning"));
  else if (repo.skipped?.length)
    body.child(
      notice(
        repo.skipped.join(", ") +
          (repo.skipped.length === 1 ? " is" : " are") +
          " not read as a definition. Check the file name and folder.",
        "warning",
      ),
    );
  else if (
    repo.saved === draft.source &&
    repo.saved !== v.state.data.activeRevision
  )
    body.child(
      note(
        "Editing the saved files. Future runs still use " +
          short(v.state.data.activeRevision) +
          ".",
      ),
    );
}

export function repositoryHistory(v, body, locked) {
  const d = v.state.data,
    repo = d.repository;
  if (!repo) return;
  body.child(path(repo.directory, v.narrow));
  if (repo.issue)
    body.child(
      notice(repo.issue + " Your draft is still available.", "warning"),
    );
  else if (repo.revision !== d.activeRevision) {
    const saved = repo.revision === repo.saved;
    const count = repo.activeChanges.length;
    body.child(
      stack()
        .p(12)
        .gap(10)
        .rounded(9)
        .border_1()
        .border_color(theme().border)
        .child(
          row()
            .justify_between()
            .child(heading(saved ? "Saved on disk" : "Changed on disk"))
            .child(note(short(repo.revision))),
        )
        .child(
          note(
            count +
              (count === 1 ? " file differs" : " files differ") +
              " from the active revision. New runs still use " +
              short(d.activeRevision) +
              ".",
          ),
        )
        .child(
          row()
            .justify_between()
            .child(
              note(
                repo.pending ? "Approval pending" : "Git staging is unchanged.",
              ),
            )
            .child(
              button(
                "review-disk",
                repo.pending ? "Review approval" : "Review activation",
                (cx) => v.factoryAction(cx, "disk"),
                "primary",
                locked,
              ),
            ),
        ),
    );
  } else body.child(note("Factory files match the active revision."));
}

export function repositoryConflict(v, body, r) {
  const { conflicts } = r.repository;
  const index = r.index ?? 0;
  const c = conflicts[index];
  const t = theme();
  body.child(
    row()
      .justify_between()
      .child(
        row()
          .child(note("File " + (index + 1) + " of " + conflicts.length))
          .child(path(c.path, v.narrow)),
      )
      .child(
        button(
          "compare-full",
          r.full ? "Show changes" : "Show full files",
          (cx) => {
            r.full = !r.full;
            cx.notify();
          },
          "link",
        ),
      ),
  );
  body.child(
    text(
      c.disk === null
        ? "Deleted on disk. Review as a new file to restore it."
        : c.draft === c.original
          ? "Only the file on disk changed. Your draft matches the original."
          : "Choose a version to review. Nothing is saved yet.",
    ),
  );
  function version(title, value) {
    const card = stack()
      .gap(6)
      .py(10)
      .rounded(6)
      .bg(t.background)
      .border_1()
      .border_color(t.border)
      .child(text(title).font_medium().px(12));
    if (value === null) card.child(note("File absent").px(12));
    else if (r.full)
      card.child(
        text(value || "Empty file", t.foreground, 12)
          .font_family("Menlo")
          .px(12),
      );
    else {
      const rows = changedRows(c.original, value);
      card.child(rows.length ? coloredRows(rows) : note("Empty file").px(12));
    }
    body.child(card);
  }
  if (r.full) version("Original", c.original);
  if (r.full || c.disk !== null) version("On disk", c.disk);
  if (r.full || c.draft !== c.original) version("Your draft", c.draft);
  if (c.combined) body.child(note("Combine keeps both additions, disk first."));
}

function conflictActions(r) {
  const { conflicts } = r.repository;
  const index = r.index ?? 0;
  const c = conflicts[index];
  const actions = [];
  if (c.canReplace) {
    if (c.draft === null)
      actions.push(["draft", "Remove file", "cmd-backspace", "⌘⌫"]);
    else
      actions.push([
        "draft",
        c.disk === null ? "Review as new file" : "Use draft",
        "cmd-e",
        "⌘E",
      ]);
  }
  if (c.combined) actions.push(["combine", "Combine", "cmd-shift-c", "⇧⌘C"]);
  if (
    index + 1 < conflicts.length &&
    conflicts.slice(index).every((file) => file.disk !== null)
  )
    actions.push([
      "all",
      index ? "Use disk for rest" : "Use disk for all",
      "cmd-shift-enter",
      "⇧⌘↩",
    ]);
  if (c.disk !== null) actions.push(["disk", "Use disk", "cmd-enter", "⌘↩"]);
  return actions;
}

function choose(v, cx, r, choice) {
  if (!controls(v) || v.state.factoryReview !== r) return;
  const { conflicts, fingerprint } = r.repository;
  const index = r.index ?? 0;
  const choices = { ...r.choices };
  if (choice === "all") {
    for (const file of conflicts.slice(index)) choices[file.path] = "disk";
  } else {
    choices[conflicts[index].path] = choice;
    if (index + 1 < conflicts.length) {
      v.state.factoryReview = { ...r, choices, index: index + 1, full: false };
      return cx.notify();
    }
  }
  v.submit(cx, {
    ...r.input,
    command: "reviewFactory",
    resolution: { fingerprint, choices },
  });
}

export function conflictKey(v, cx, key) {
  const s = v.state,
    r = s.factoryReview;
  if (
    !r?.repository?.conflicts.length ||
    s.picker ||
    s.drawer ||
    s.menu ||
    s.modelPicker
  )
    return false;
  const action = conflictActions(r).find(([, , binding]) => key === binding);
  if (!action) return false;
  choose(v, cx, r, action[0]);
  return true;
}

function conflictFooter(v, r) {
  const buttons = row()
    .w_full()
    .justify_end()
    .child(
      button(
        "resolve-back",
        "Back",
        (cx) => v.back(cx),
        "link",
        v.state.pending,
        v.narrow || v.state.pending ? "" : "Esc",
      ),
    );
  const locked = !controls(v);
  for (const [id, title, , shortcut] of conflictActions(r)) {
    buttons.child(
      button(
        "resolve-" + id,
        title,
        (cx) => choose(v, cx, r, id),
        id === "disk" ? "primary" : "",
        locked,
        v.narrow || locked ? "" : shortcut,
      ),
    );
  }
  return workFooter(v, null, buttons);
}

export function repositoryFooter(v, r, action) {
  const repo = r.repository;
  if (repo?.conflicts.length) return conflictFooter(v, r);
  const cancel = button(
    "exit-draft",
    v.state.editing ? "Continue editing" : "Back",
    (cx) => v.back(cx),
    "link",
    v.state.pending,
  );
  if (r.blocked)
    return workFooter(
      v,
      note("No files written"),
      row()
        .child(cancel)
        .child(
          button(
            "review-baseline",
            "Review baseline",
            (cx) => v.navigate(cx, "Revisions"),
            "primary",
            !controls(v),
          ),
        ),
    );
  const buttons = row().child(cancel);
  if (repo.writes)
    buttons.child(
      action("Save only", "saveOnly", repo.canActivate ? "" : "primary"),
    );
  if (repo.canActivate)
    buttons.child(
      action(
        repo.writes
          ? "Save & activate"
          : r.kind === "approve"
            ? "Approve revision"
            : "Activate revision",
        "activate",
        "primary",
      ),
    );
  return workFooter(
    v,
    note(
      repo.writes
        ? repo.writes + (repo.writes === 1 ? " file changed" : " files changed")
        : "No files will be written.",
    ),
    buttons,
  );
}
