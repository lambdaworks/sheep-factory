import { theme } from "herdr";
import { label } from "../model.js";
import { row, text, note, heading, section, button } from "./shared.js";

export function replayView(v, body, report, example = false) {
  const card = section(
    (example ? "SYNTHETIC   /   " : "REPLAY   /   ") + report.pairs + " PAIRS",
  );
  card.child(
    row()
      .child(heading(label(report.status)))
      .child(note("Model cost $0 · " + report.changed.length + " changes")),
  );
  const a = report.baseline,
    b = report.candidate;
  for (const [key, title] of [
    ["threshold", "Threshold"],
    ["recommendations", "Recommendations"],
    ["falsePositives", "False positives"],
    ["goodHeld", "Good changes held"],
  ]) {
    card.child(
      row()
        .child(text(title).w(168))
        .child(heading(a[key] + "   →   " + b[key])),
    );
  }
  for (const reason of report.reasons)
    card.child(text(reason, theme().blocked));
  if (report.regressions.length)
    card.child(
      text(
        "Additional good holds · " + report.regressions.join(", "),
        theme().blocked,
      ),
    );
  if (report.excluded?.length)
    card.child(
      note(
        "Excluded · " +
          report.excluded.map((x) => x.id + " (" + x.reason + ")").join(", "),
      ),
    );
  if (report.decisions.length)
    card.child(
      note("Task   /   Owner outcome   /   Score   /   Baseline → Candidate"),
    );
  for (const d of report.decisions) {
    const decision = (x) => (x ? "Recommend" : "Hold");
    card.child(
      row()
        .child(
          example
            ? text(d.id)
            : button("case-" + d.runId, d.runId, (cx) =>
                v.navigate(cx, v.state.page, d.runId),
              ),
        )
        .child(note(d.outcome + " · " + d.value))
        .child(
          text(
            decision(d.before) + " → " + decision(d.after),
            d.before === d.after
              ? theme().muted
              : d.outcome === "good"
                ? theme().blocked
                : theme().done,
          ),
        ),
    );
  }
  body.child(card);
}

export function discoveryLinks(v, card, pattern, key) {
  const s = v.state;
  const expanded = s.discovery === key;
  card.child(
    button(
      "inspect-" + key,
      expanded ? "Hide discovery cases" : "Inspect discovery cases",
      (cx) => {
        s.discovery = expanded ? null : key;
        cx.notify();
      },
    ),
  );
  if (!expanded) return;
  for (const d of pattern.discovery) {
    const group = pattern.support.includes(d.id)
      ? "Supporting"
      : pattern.counterexamples.includes(d.id)
        ? "Counterexample"
        : "Other";
    card.child(
      row()
        .child(
          button("discovery-" + key + "-" + d.runId, d.runId, (cx) =>
            v.navigate(cx, v.state.page, d.runId),
          ),
        )
        .child(
          note(
            [group, d.outcome, d.value, d.reason]
              .filter((x) => x !== "")
              .join(" · "),
          ),
        ),
    );
  }
  if (pattern.missing.length)
    card.child(note("Unknown labels · " + pattern.missing.join(", ")));
  if (pattern.unscored.length)
    card.child(note("Unavailable scores · " + pattern.unscored.join(", ")));
}
