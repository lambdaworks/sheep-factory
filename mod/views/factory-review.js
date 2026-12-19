import { theme } from "herdr";
import {
  button,
  controls,
  heading,
  notice,
  note,
  row,
  short,
  stack,
  text,
} from "./shared.js";
import { coloredRows, diffText } from "./diff.js";
import { unifiedRows, instructionRows } from "./diff-model.js";
import { modelSummary } from "./model-picker.js";
import { skillPath } from "./factory-navigation.js";

function changeCard(name, kind, rows) {
  const t = theme();
  const stats = row().gap(5);
  if (kind && kind !== "Modified") stats.child(note(kind));
  if (rows.length)
    stats
      .child(
        text("+" + rows.filter((r) => r.kind === "added").length, t.ansi2, 12),
      )
      .child(
        text(
          "−" + rows.filter((r) => r.kind === "removed").length,
          t.ansi1,
          12,
        ),
      );
  return stack()
    .p(12)
    .gap(10)
    .bg(t.background)
    .rounded(9)
    .border_1()
    .border_color(t.border)
    .child(
      row()
        .flex_nowrap()
        .child(
          text(name).font_family("Menlo").flex_1().truncate().tooltip(name),
        )
        .child(stats),
    );
}

export function reviewChanges(v, body, r) {
  for (const change of r.changes) {
    const rows = unifiedRows(change.patch ?? "");
    const card = changeCard(change.path, change.kind, rows);
    if (rows.length) card.child(coloredRows(rows, 2));
    else if (change.patch)
      card.child(
        diffText("factory-" + r.candidate + "-" + change.path, change.patch),
      );
    body.child(card);
  }
  const restore = r.kind === "restore";
  const schedules = v.state.data.scheduleCounts?.total;
  const summary = restore
    ? "Restoring creates generation " + (r.generation + 1) + "."
    : "Future runs will use revision " + short(r.candidate) + ".";
  body.child(
    notice(
      summary +
        " Existing runs keep their revisions." +
        (schedules
          ? " Review pinned schedules before they can run again."
          : ""),
      schedules ? "warning" : "info",
    ),
  );
  if (r.modelPlan) modelSummary(v, body, r.modelPlan);
}

export function replaceDraft(v) {
  return button(
    "reload-draft",
    "Replace local edits with saved copy",
    (cx) => {
      v.submit(cx, {
        command: "openFactoryDraft",
        source: v.state.data.activeRevision ?? v.factoryEdit.source,
      });
    },
    "danger",
    !controls(v),
  );
}

// Local preview only. Source edits are against the pinned bytes. Unconverted
// form inputs are compared to their original values, never serialized as YAML.
export function draftConflict(v, body, edits, patch) {
  const d = v.factoryEdit,
    form = d.visual?.form;
  body
    .child(
      notice(
        "The saved draft changed elsewhere. Your local edits are still here.",
        "warning",
      ),
    )
    .child(row().child(replaceDraft(v)))
    .child(
      row()
        .justify_between()
        .child(heading("Local changes"))
        .child(note("Draft from " + short(d.source))),
    );
  function compare(name, before, after) {
    const pair = instructionRows({ before: before ?? "", after: after ?? "" });
    const rows = [
      ...pair.before.filter((r) => r.kind === "removed"),
      ...pair.after.filter((r) => r.kind === "added"),
    ];
    const card = changeCard(
      name,
      before == null ? "Added" : after == null ? "Removed" : "Modified",
      rows,
    );
    if (rows.length) card.child(coloredRows(rows));
    body.child(card);
  }
  for (const edit of edits)
    compare(
      edit.path,
      d.files.find((f) => f.path === edit.path).content,
      edit.content,
    );
  for (const [key, value] of Object.entries(patch.changes)) {
    const stage = form.stages[Number(key.split(".")[0])];
    const worker = form.workers.find((w) => key.startsWith(w.prefix));
    const path = key.endsWith(".prompt")
      ? stage?.promptFile
      : key.endsWith(".outputs")
        ? null
        : worker?.file;
    compare((path || "factory.yaml") + " · " + key, form.values[key], value);
  }
  for (const skill of patch.skills) {
    const base = form.skills.find(
      (item) => item.worker === skill.worker && item.name === skill.name,
    );
    compare(skillPath(skill.worker, skill.name), base?.body, skill.body);
  }
  body.child(
    note("Replacing the local draft removes the edits in this panel."),
  );
}
