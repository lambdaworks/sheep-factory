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
import { workFooter } from "./work-ui.js";

export function repositoryNotice(v, body, draft, compact = false) {
  const repo = v.state.data.repository;
  if (!repo) return;
  if (!compact) body.child(path(repo.directory, v.narrow));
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
  const conflict = r.repository.conflicts[r.index ?? 0];
  const t = theme();
  const version = (title, value, color) =>
    stack()
      .gap(6)
      .child(text(title, color, 13).font_medium())
      .child(
        stack()
          .p(10)
          .rounded(6)
          .bg(color.slice(0, 7) + "16")
          .child(
            text(value ?? "File absent", t.foreground, 13).font_family("Menlo"),
          ),
      );
  body.child(path(conflict.path, v.narrow));
  if (r.reload) {
    body
      .child(
        notice(
          "Showing the file from disk. Your private draft is still available.",
        ),
      )
      .child(version("On disk · Read only", conflict.disk, t.accent));
    return;
  }
  body
    .child(
      notice(
        conflict.disk === null
          ? "Deleted on disk. Review this file as an addition to recreate it."
          : "Changed on disk. Compare both versions before saving.",
        "warning",
      ),
    )
    .child(version("When you started", conflict.original, t.muted))
    .child(version("On disk", conflict.disk ?? "Deleted on disk", t.accent))
    .child(version("Your draft", conflict.draft ?? "Remove file", t.ansi2));
  if (conflict.combined)
    body.child(
      note(
        "Combine both additions in the next review, or reload to inspect the file on disk.",
      ),
    );
  else if (conflict.disk !== null)
    body.child(
      note(
        "Reload to inspect the file on disk. You can return to your private draft at any time.",
      ),
    );
}

function conflictFooter(v, r) {
  const { conflicts, fingerprint } = r.repository;
  const index = r.index ?? 0,
    c = conflicts[index],
    locked = !controls(v);
  const buttons = row();
  const choose = (cx, choice) => {
    const choices = { ...r.choices, [c.path]: choice };
    if (index + 1 < conflicts.length) {
      Object.assign(r, { choices, index: index + 1, reload: false });
      cx.notify();
    } else
      v.submit(cx, {
        ...r.input,
        command: "reviewFactory",
        resolution: { fingerprint, choices },
      });
  };
  const toggle = (cx) => {
    r.reload = !r.reload;
    cx.notify();
  };
  const add = (name, id, click, style = "") =>
    buttons.child(button("resolve-" + id, name, click, style, locked));
  if (r.reload) {
    add("Return to draft", "return", toggle);
    add("Use disk version", "disk", (cx) => choose(cx, "disk"), "primary");
  } else {
    add("Back", "back", (cx) => v.back(cx), "link");
    if (c.disk !== null) add("Reload from disk", "reload", toggle);
    if (c.canReplace)
      add(
        c.disk === null ? "Review as new file" : "Use draft",
        "draft",
        (cx) => choose(cx, "draft"),
        c.combined ? "" : "primary",
      );
    if (c.combined)
      add(
        "Combine in draft",
        "combine",
        (cx) => choose(cx, "combine"),
        "primary",
      );
  }
  return workFooter(
    v,
    note(
      conflicts.length > 1
        ? "File " + (index + 1) + " of " + conflicts.length
        : "Draft saved privately",
    ),
    buttons,
  );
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
