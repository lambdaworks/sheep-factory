import { names as harnessNames } from "./harnesses.js";
import { theme } from "herdr";
import {
  button,
  controls,
  heading,
  icon,
  notice,
  note,
  row,
  short,
  stack,
  text,
} from "./shared.js";
import { repositoryConflict } from "./repository.js";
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
  const repo = r.repository;
  if (r.setupFolder) body.child(note(r.setupFolder));
  if (repo) {
    body.child(
      row()
        .flex_nowrap()
        .gap(9)
        .child(icon("folder"))
        .child(text(repo.writes ? "Save to" : "Folder", theme().muted))
        .child(
          text(repo.directory)
            .font_family("Menlo")
            .flex_1()
            .tooltip(repo.directory),
        ),
    );
    if (repo.conflicts.length) return repositoryConflict(v, body, r);
    if (
      r.changes.some(
        (c) => c.path.startsWith("Shared/") || c.path.startsWith("Effective/"),
      )
    ) {
      body
        .child(heading("Review shared update"))
        .child(
          notice(
            "Check the pinned commits, shared definitions and effective values. Only local files are saved to the checkout. Activation applies to future runs.",
          ),
        );
    } else if (!repo.writes)
      body.child(
        notice(
          "Files on disk · " +
            short(r.candidate) +
            ". New runs still use " +
            short(r.base) +
            ".",
        ),
      );
  }
  if (r.blocked)
    body.child(
      notice(
        "The files changed after the experiment. Review the baseline and compare again before approval.",
        "warning",
      ),
    );
  const changed = r.modelPlan?.stages.filter((stage) => {
    const old = v.state.data.graph?.stages?.find(
      (previous) => previous.worker === stage.worker,
    );
    return (old?.harness ?? "codex") !== (stage.harness ?? "codex");
  });
  if (changed?.length) {
    body.child(heading("Worker harness changes"));
    for (const stage of changed)
      body.child(
        text(
          stage.worker +
            " → " +
            harnessNames[stage.harness ?? "codex"] +
            " · " +
            (stage.model || "Default"),
        ),
      );
    body.child(
      note(
        "The selected providers receive task details, selected files and review evidence. Sign in on each machine before starting a run.",
      ),
    );
  }
  renderChanges(body, r.changes, r.candidate);
  if (
    [...r.changes, ...(repo?.activation ?? [])].some(
      (change) =>
        change.path.startsWith("automations/") ||
        change.path.startsWith("Effective/automations/"),
    )
  )
    body.child(
      note(
        "Saving or activating an automation won’t authorize runs on this Mac.",
      ),
    );
  if (r.blocked) return;
  if (repo?.activation.length) {
    body.child(heading("Changes from the active revision"));
    renderChanges(body, repo.activation, r.candidate + "-active");
  }
  if (repo?.writes) {
    body.child(heading("Revision for future runs"));
    if (repo.canActivate)
      body.child(
        row()
          .justify_between()
          .child(text("Save & activate"))
          .child(note("New revision · " + short(r.candidate))),
      );
    body.child(
      row()
        .justify_between()
        .child(text("Save only"))
        .child(note("Current revision · " + short(r.base))),
    );
    body.child(
      note(
        "Saving leaves Git staging unchanged. Queued and running deliveries keep their revision.",
      ),
    );
    if (repo.pending)
      body.child(note("Save only leaves the decision pending."));
    if (v.state.data.scheduleCounts?.total)
      body.child(
        notice("Review pinned schedules after activation.", "warning"),
      );
    return;
  }
  showSummary(v, body, r);
}
function renderChanges(body, changes, id) {
  for (const change of changes) {
    const rows = unifiedRows(change.patch ?? "");
    const card = changeCard(change.path, change.kind, rows);
    if (rows.length) card.child(coloredRows(rows, 2));
    else if (change.patch)
      card.child(diffText("factory-" + id + "-" + change.path, change.patch));
    body.child(card);
  }
}
function showSummary(v, body, r) {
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
