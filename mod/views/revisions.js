import { theme } from "herdr";
import { label } from "../model.js";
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
  if (data.activeRevision)
    active.child(row().child(inspect(data.activeRevision, "View blueprint")));
  else
    active.child(
      note(
        snapshots.length
          ? "Inspect a stored revision to bind this checkout."
          : "Validate and import a factory in Blueprint.",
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
      list.child(
        row()
          .child(inspect(r.digest, "Inspect " + short(r.digest)))
          .child(note(details.join(" · ") || "Stored"))
          .child(note(r.imported?.slice(0, 10) || "")),
      );
    }
    body.child(list);
  }
  if (data.history?.length) body.child(heading("Decision history"));
  for (const item of data.history || []) {
    const title =
      item.kind === "undo"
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
          "Proposal " +
            short(item.proposal) +
            (item.comparison ? " · Comparison " + short(item.comparison) : ""),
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
