import { theme } from "herdr";
import { reader } from "./blueprint.js";
import { fileGroups, label } from "../model.js";
import {
  short,
  row,
  text,
  note,
  heading,
  section,
  button,
  path,
} from "./shared.js";

export function revisionFiles(v, body) {
  const { data, revision, source } = v.state;
  const b = data.graph;
  if (b?.revision === revision && source?.revision === revision)
    return reader(v, body, b, source);
  body.child(
    row()
      .child(button("back-history", "← History", (cx) => v.back(cx)))
      .child(heading("Revision " + short(revision))),
  );
  body.child(path(revision, v.narrow));
  if (b?.revision !== revision)
    return body.child(note(data.diagnostic || "Loading revision files…"));
  body.child(
    b.source
      ? path("Imported from · " + b.source, v.narrow)
      : note("Stored revision · No import directory"),
  );
  const files = section("PINNED FILES   /   " + b.sources.length);
  for (const [group, entries] of fileGroups(b.sources)) {
    if (group) files.child(note(group).font_semibold().mt(5));
    for (const { path: file, index } of entries) {
      const yaml = file === "factory.yaml";
      files.child(
        row()
          .child(
            button(
              "revision-file-" + index,
              yaml ? "YAML" : "View",
              (cx) =>
                yaml ? v.showYaml(cx) : v.inspectSource(cx, revision, index),
              "",
              !v.state.online || v.state.pending,
            ),
          )
          .child(path(file, v.narrow)),
      );
    }
  }
  body.child(files);
}

export function revisionView(v, body, data, locked) {
  const snapshots = v.state.data.revisions;
  const active = section(
    data.activeRevision
      ? "ACTIVE   /   GENERATION " + data.generation
      : "SETUP REQUIRED",
  )
    .child(heading("Active revision · " + short(data.activeRevision)))
    .child(note("Latest import · " + short(data.latestImport)))
    .child(
      note(
        "Approval and undo affect future runs in this checkout. Existing runs keep their revisions.",
      ),
    );
  const inspect = (digest, title) =>
    button(
      "inspect-" + digest,
      title,
      (cx) => v.navigate(cx, "Blueprint", null, digest),
      "",
      v.state.pending,
    );
  const files = (digest) =>
    button(
      "files-" + digest,
      "Files & details",
      (cx) => v.navigate(cx, "Revisions", null, digest),
      "",
      v.state.pending,
    );
  if (data.activeRevision)
    active.child(
      row()
        .child(inspect(data.activeRevision, "View factory"))
        .child(files(data.activeRevision)),
    );
  else
    active.child(
      note(
        snapshots.length
          ? "Inspect a stored revision to bind this checkout."
          : "Validate and import a factory in Factory → Workflow.",
      ),
    );
  if (data.undo)
    active.child(
      button(
        "undo-activation",
        "Undo to " + short(data.undo.previous),
        (cx) => v.submit(cx, data.undo),
        "danger",
        locked,
      ),
    );
  if (data.missingUndo)
    active.child(
      path("Undo unavailable. Restore revision " + data.missingUndo, v.narrow),
    );
  active.child(
    row().child(
      button(
        "import-history",
        "Import factory…",
        (cx) => v.chooseFactory(cx),
        "",
        locked,
      ),
    ),
  );
  body.child(active);
  const other = snapshots.filter((r) => r.digest !== data.activeRevision);
  if (other.length) {
    const list = section("OTHER REVISIONS   /   " + other.length);
    for (const r of other) {
      const generations = new Set();
      for (const e of data.history || []) {
        if (e.kind === "reject") continue;
        if (e.revision === r.digest) generations.add(e.generation);
        if (e.previous === r.digest) generations.add(e.generation - 1);
      }
      const details = [...generations]
        .sort((a, b) => b - a)
        .map((n) => "Generation " + n);
      if (r.digest === data.latestImport) details.push("Latest import");
      const entry = row()
        .child(inspect(r.digest, "Inspect " + short(r.digest)))
        .child(files(r.digest));
      if (data.activeRevision && (generations.size || r.fromImport))
        entry.child(
          button(
            "restore-" + r.digest,
            generations.size ? "Review restore" : "Review changes",
            (cx) => v.factoryAction(cx, "revision", r.digest),
            "",
            locked,
          ),
        );
      list.child(
        entry
          .child(note(details.join(" · ") || "Stored"))
          .child(note(r.imported?.slice(0, 10) || "")),
      );
    }
    body.child(list);
  }
  if (data.history?.length) body.child(heading("Decision history"));
  for (const item of data.history || []) {
    const title =
      item.kind === "manual"
        ? "Manual edit"
        : item.kind === "restore"
          ? "Restored"
          : item.kind === "undo"
            ? "Undone"
            : item.kind === "approve"
              ? "Approved"
              : "Rejected";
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
          ["manual", "restore"].includes(item.kind)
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
