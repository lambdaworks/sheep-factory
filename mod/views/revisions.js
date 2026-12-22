import { theme } from "herdr";
import { displayName, factoryDestination } from "./factory-navigation.js";
import { repositoryHistory } from "./repository.js";
import { generations } from "./factory-model.js";
import { workList, record } from "./work-ui.js";
import { reader } from "./blueprint.js";
import { fileGroups, label } from "../model.js";
import {
  short,
  stack,
  row,
  text,
  note,
  heading,
  section,
  button,
  path,
  notice,
} from "./shared.js";

export function revisionFiles(v, body) {
  const { data, revision, source } = v.state;
  const b = data.graph;
  if (b?.revision === revision && source?.revision === revision)
    return reader(v, body, b, source);
  if (b?.revision !== revision)
    return body.child(note(data.diagnostic || "Loading revision files…"));
  body.child(
    b.source
      ? path(b.source, v.narrow)
      : note("Stored revision · No import directory"),
  );
  const rows = [];
  const role = {
    "": "Workflow & defaults",
    "Stage prompts": "Stage prompt",
    "Worker instructions": "Worker instructions",
    "Shared skills": "Shared skill",
    "Scoring rubrics": "Scoring rubric",
    "Other files": "Other file",
  };
  for (const [group, entries] of fileGroups(b.sources)) {
    for (const { path: file, index, nested, worker } of entries) {
      const description = nested
        ? displayName(worker) +
          (b.sources.includes(file.slice(("workers/" + worker + "/").length))
            ? " override"
            : " skill")
        : role[group];
      const view = button(
        "revision-file-" + index,
        "View",
        (cx) => v.inspectSource(cx, revision, index),
        "link",
        !v.state.online || v.state.pending,
      );
      const line = row()
        .flex_nowrap()
        .child(
          text(file).font_family("Menlo").flex_1().truncate().tooltip(file),
        );
      if (!v.narrow) line.child(note(description));
      rows.push(line.child(view));
    }
  }
  if (rows.length) body.child(workList(rows));
  body
    .child(note("Inspecting a revision leaves the active factory unchanged."))
    .child(path(revision, v.narrow));
}

const captions = {
  manual: "Manual edit",
  commit: "From commit",
  restore: "Restored",
  undo: "Undone",
  approve: "Approved",
  reject: "Rejected",
};
export function revisionView(v, body, data, locked) {
  const t = theme();
  const s = v.state,
    snapshots = s.data.revisions;
  const entries = generations(data);
  const current = entries[0];
  const seen = new Set();
  const inspect = (id, digest, active) =>
    button(
      "inspect-" + id,
      active ? "View active" : "Inspect",
      (cx) => v.navigate(cx, "Blueprint", null, digest),
      "",
      s.pending,
    );
  const files = (id, digest) =>
    button(
      "files-" + id,
      "Files & details",
      (cx) => v.navigate(cx, "Revisions", null, digest),
      "",
      s.pending,
    );
  const review = (id, digest, restore) =>
    button(
      "restore-" + id,
      restore ? "Review restore" : "Review changes",
      (cx) => v.factoryAction(cx, "revision", digest),
      "",
      locked,
    );
  repositoryHistory(v, body, locked);
  if (current) {
    body.child(
      notice(
        (current.kind === "restore" ? "Restored revision " : "Revision ") +
          short(current.digest) +
          " is active for future runs.",
        "success",
        t.ansi2,
      ),
    );
    const definitions =
      s.data.graph?.revision === current.digest
        ? s.data.graph.automations
        : null;
    if (definitions?.length) {
      const count = definitions.filter((a) => a.enabled).length;
      body.child(
        row()
          .justify_between()
          .child(
            stack()
              .flex_1()
              .child(
                text(
                  definitions.length === 1
                    ? definitions[0].displayName
                    : "Automations",
                ).font_medium(),
              )
              .child(
                note(
                  (definitions.length === 1
                    ? count
                      ? "Enabled"
                      : "Disabled"
                    : count + " of " + definitions.length + " enabled") +
                    " in repository · Not authorized on this Mac",
                ),
              ),
          )
          .child(
            button(
              "history-automations",
              "View automations",
              (cx) => factoryDestination(v, cx, "Automations"),
              "",
              locked,
            ),
          ),
      );
    }
    const rows = entries.map((entry) => {
      const { generation, digest, kind } = entry;
      const active = entry === current;
      const id = "generation-" + generation;
      const buttons = [files(id, digest)];
      if (!seen.has(digest)) {
        buttons.push(inspect(id, digest, active));
        if (!active) buttons.push(review(id, digest, true));
      }
      seen.add(digest);
      const meta = [
        captions[kind] ??
          (generation === 1 ? "Initial binding" : "Previously active"),
        active ? "Active" : null,
        digest === data.latestImport ? "Latest import" : null,
      ]
        .filter(Boolean)
        .join(" · ");
      return record(
        v,
        "Generation " + generation + " · " + short(digest),
        meta,
        ...buttons,
      );
    });
    body.child(workList(rows));
    if (s.data.scheduleCounts?.total && current.generation > 1)
      body
        .child(heading("Pinned schedules"))
        .child(
          note(
            "Schedules pinned to older generations cannot start. Review their launch settings in Schedules.",
          ),
        );
  } else
    body.child(
      note(
        snapshots.length
          ? "Inspect a stored revision to bind this checkout."
          : "Import a factory to get started.",
      ),
    );
  if (data.undo)
    body.child(
      row().child(
        button(
          "undo-activation",
          "Undo to " + short(data.undo.previous),
          (cx) => v.factoryAction(cx, "decision", data.undo),
          "danger",
          locked,
        ),
      ),
    );
  if (data.missingUndo)
    body.child(
      path("Undo unavailable. Restore revision " + data.missingUndo, v.narrow),
    );
  const others = snapshots.filter((r) => !seen.has(r.digest));
  if (others.length) {
    body.child(heading("Other revisions")).child(
      workList(
        others.map((r) => {
          const buttons = [
            files(r.digest, r.digest),
            inspect(r.digest, r.digest, false),
          ];
          if (data.activeRevision && r.fromImport)
            buttons.push(review(r.digest, r.digest, false));
          return record(
            v,
            short(r.digest),
            [
              r.digest === data.latestImport ? "Latest import" : "Stored",
              r.imported?.slice(0, 10),
            ]
              .filter(Boolean)
              .join(" · "),
            ...buttons,
          );
        }),
      ),
    );
  }
  if (!data.history?.length) return;
  body.child(
    row().child(
      button(
        "toggle-decisions",
        (s.showDecisions ? "▾  " : "›  ") +
          "Decision history  ·  " +
          data.history.length,
        (cx) => {
          s.showDecisions = !s.showDecisions;
          cx.notify();
        },
        "link",
      ),
    ),
  );
  if (!s.showDecisions) return;
  for (const item of data.history || []) {
    const title = captions[item.kind];
    const card = section(
      title.toUpperCase() + "   /   " + item.actor + "   ·   " + item.at,
    )
      .child(
        text(
          item.kind === "reject"
            ? item.reason
            : short(item.previous) +
                " → " +
                short(item.revision) +
                " · generation " +
                item.generation,
        ),
      )
      .child(
        note(
          item.kind === "commit"
            ? "Commit " + short(item.source)
            : ["manual", "restore"].includes(item.kind)
              ? "Reviewed diff " + short(item.proposal)
              : "Proposal " +
                short(item.proposal) +
                (item.comparison
                  ? " · Comparison " + short(item.comparison)
                  : ""),
        ),
      );
    const f = item.followup;
    if (f) followup(card, item);
    body.child(card);
  }
}

export function followup(card, item) {
  const f = item.followup;
  const describe = (r) =>
    r.accepted +
    "/" +
    r.count +
    " accepted · " +
    r.failedChecks.length +
    " failed checks" +
    (r.falsePositives
      ? " · " +
        r.falsePositives.length +
        " false positives · " +
        r.goodHeld.length +
        " good changes held"
      : "");
  card
    .child(
      heading(
        label(f.status) +
          " · " +
          f.after.count +
          "/" +
          (f.window ?? f.minimum) +
          " tasks · minimum " +
          f.minimum,
      ),
    )
    .child(note(item.policy.taskType + " · " + item.policy.evaluator))
    .child(text("Prior · " + describe(f.before)))
    .child(text("After · " + describe(f.after)));
  for (const alert of f.alerts)
    card.child(
      text(
        alert.reason +
          " · limit " +
          alert.limit +
          " · " +
          alert.cases.join(", "),
        theme().blocked,
      ),
    );
}
