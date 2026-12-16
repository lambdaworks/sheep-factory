import { theme } from "herdr";
import {
  short,
  row,
  text,
  note,
  heading,
  section,
  button,
  field,
  path,
  controls,
} from "./shared.js";
import { replayView, discoveryLinks } from "./replay.js";
import {
  revisionView,
  approvalButton,
  benchmarkDecision,
} from "./revisions.js";
import { factorySetup } from "./setup.js";

export function improveView(v, body) {
  const s = v.state,
    data = s.data.improve;
  if (!data) return body.child(note("Loading improvement evidence…"));
  const locked = !controls(v) || s.loading;
  const choose = (id, cx) => {
    s.proposal = id;
    s.comparison = null;
    s.discovery = null;
    v.rejection.set_value("");
    cx.notify();
  };
  const selected = data.proposals.find(
    (item) => item.draft.digest === s.proposal,
  );
  const unbound = !s.data.activeRevision;
  if (unbound) {
    factorySetup(v, body, data, locked);
    if (s.setup || !data.benchmarks?.length) return;
    body.child(heading("Saved benchmarks"));
  } else if (!selected) revisionView(v, body, data, locked);
  if (!unbound)
    body
      .child(heading("Shadow threshold"))
      .child(note("Compare recommendations from reviewed production tasks."));
  if (selected) {
    const { draft: d, rejection, comparisons } = selected;
    const card = section("PROPOSAL   /   " + short(d.digest));
    card
      .child(
        button(
          "back-improve",
          "← Investigations",
          (cx) => choose(null, cx),
          "",
          s.pending,
        ),
      )
      .child(heading(d.title))
      .child(text(d.diagnosis))
      .child(path(d.patch, v.narrow))
      .child(note(d.expectedEffect))
      .child(note(d.costRisk))
      .child(
        path(
          "Base and undo target " + d.revision + "\nCandidate " + d.candidate,
          v.narrow,
        ),
      );
    const rules = d.protocol;
    card.child(
      text(
        rules
          ? `Minimum ${rules.minPairs} pairs · ${rules.minReduction} fewer false positives · up to ${rules.maxExtraHolds} new good holds · no check regressions · ${rules.timeoutMs} ms · $${rules.costCeilingUsd} ceiling`
          : "Exploratory only. No project protocol was selected.",
      ),
    );
    if (rules)
      card.child(
        note(
          "Follow up on the latest " +
            (rules.observationWindow ?? rules.minPairs) +
            " production tasks of type " +
            d.taskType +
            ". Flag extra good holds above the limit or any failed check.",
        ),
      );
    discoveryLinks(v, card, d, d.digest);
    if (selected.decision?.kind === "approve")
      card.child(
        text(
          "Approved by " +
            selected.decision.actor +
            " · generation " +
            selected.decision.generation,
        ),
      );
    else if (rejection)
      card.child(
        text(
          "Rejected by " + rejection.actor + " · " + rejection.reason,
          theme().blocked,
        ),
      );
    else {
      if (selected.stale || !selected.available)
        card.child(
          text("Base changed or evidence is unavailable.", theme().blocked),
        );
      card
        .child(
          note(
            "Replay uses only later tasks. The first comparison may have no pairs yet.",
          ),
        )
        .child(
          button(
            "compare",
            "Compare held-out cases",
            (cx) => v.submit(cx, { command: "compare", proposal: d.digest }),
            "primary",
            locked || selected.stale || !selected.available,
          ),
        )
        .child(field("Rejection reason", v.rejection))
        .child(
          button(
            "reject",
            "Reject proposal",
            (cx) => {
              const reason = v.rejection.value().trim();
              if (!reason) {
                s.notice = "Enter a rejection reason.";
                v.rejection.focus();
                cx.notify();
                return;
              }
              v.submit(cx, { command: "reject", proposal: d.digest, reason });
            },
            "danger",
            locked,
          ),
        );
    }
    body.child(card);
    const report =
      comparisons.find((c) => c.digest === s.comparison) ||
      comparisons[comparisons.length - 1];
    if (report) {
      const history = row();
      comparisons.forEach((c, i) =>
        history.child(
          button(
            "history-" + c.digest,
            "Replay " + (i + 1) + " · " + c.pairs + " pairs",
            (cx) => {
              s.comparison = c.digest;
              cx.notify();
            },
            report === c ? "selected" : "",
          ),
        ),
      );
      body.child(history).child(note(report.at + " · " + short(report.digest)));
      replayView(v, body, report);
      if (selected.approval?.comparison === report.digest)
        body.child(
          section("OWNER DECISION")
            .child(path("Comparison " + report.digest, v.narrow))
            .child(
              note(
                "Activate the reviewed threshold for future deliveries in this checkout.",
              ),
            )
            .child(approvalButton(v, selected.approval, locked)),
        );
    }
    return;
  }
  if (!unbound && data.issue) body.child(text(data.issue, theme().blocked));
  for (const experiment of data.benchmarks || []) {
    const { id, suite, report } = experiment;
    const card = section("OFFLINE BENCHMARK   /   " + suite)
      .child(heading(id + " · " + report.verdict))
      .child(
        text(
          `${report.pairs} pairs · ${report.wins} wins · ${report.losses} losses · ${report.ties} ties`,
        ),
      )
      .child(
        note(
          `${report.incomplete} incomplete · ${report.mixed} mixed · $${report.costUsd} model cost`,
        ),
      );
    if (report.pairs)
      card.child(
        text(
          "Hidden tests passed on " +
            Math.round(report.baselineRate * 100) +
            "% → " +
            Math.round(report.candidateRate * 100) +
            "% of paired tasks",
        ),
      );
    if (report.state === "budget") card.child(note("Trial budget exhausted."));
    for (const task of report.tasks) {
      const status = task.checkRegression ? " · check regression" : "";
      card.child(text(task.id + " · " + task.result + status));
    }
    if (report.state === "running")
      card.child(
        button(
          "cancel-benchmark-" + id,
          "Cancel benchmark",
          (cx) => v.submit(cx, { command: "cancelBenchmark", experiment: id }),
          "danger",
          locked,
        ),
      );
    if (experiment.plan) benchmarkDecision(v, card, experiment, locked);
    body.child(card);
  }
  if (unbound) return;
  if (data.proposals.length) {
    const log = section("PROPOSAL HISTORY");
    for (const item of data.proposals) {
      const reports = item.comparisons;
      const state =
        item.decision?.kind === "approve"
          ? "Approved"
          : item.rejection
            ? "Rejected"
            : item.stale
              ? "Stale"
              : reports[reports.length - 1]?.status || "Draft";
      log.child(
        row()
          .child(
            button(
              "proposal-" + item.draft.digest,
              short(item.draft.digest),
              (cx) => choose(item.draft.digest, cx),
            ),
          )
          .child(text(item.draft.title))
          .child(note(state)),
      );
    }
    body.child(log);
  }
  for (const hint of data.instructions || []) {
    body.child(
      section("BUILDER EXPERIMENT   /   " + hint.suite)
        .child(text(hint.instruction))
        .child(
          note(
            "Based on " +
              hint.support.length +
              " discovery cases. Test the edit on held-out cases before owner review.",
          ),
        )
        .child(
          path(
            "improve experiment " +
              hint.suite.slice(0, 25) +
              "-" +
              hint.source.slice(0, 10) +
              " " +
              hint.suite +
              " " +
              hint.source,
            v.narrow,
          ),
        ),
    );
  }
  const suggestions = data.patterns.filter((p) => !p.suppressed && !p.open);
  if (!suggestions.length)
    body.child(
      section("DISCOVERY")
        .child(text("No new suggestions"))
        .child(
          note(
            "One false positive opens a manual investigation. Ten distinct failures with the same reason in the last 100 eligible tasks flag a pattern.",
          ),
        ),
    );
  for (const p of suggestions) {
    const card = section(
      (p.automatic ? "REPEATED FAILURE" : "MANUAL INVESTIGATION") +
        "   /   " +
        p.taskType,
    );
    card
      .child(heading(p.reason))
      .child(
        text(
          `${p.support.length} of ${p.population} tasks · ${Math.round(p.affectedFraction * 100)}% affected`,
        ),
      )
      .child(
        note(
          `${p.falsePositives.length} false positives · ${p.counterexamples.length} counterexamples · ${p.missing.length} unknown labels · ${p.unscored.length} unavailable scores`,
        ),
      );
    if (p.priorReason)
      card.child(text("Previously rejected · " + p.priorReason));
    discoveryLinks(v, card, p, p.patternId);
    const submit = (cx, protocol) =>
      v.submit(cx, { command: "draft", pattern: p.patternId, protocol });
    card
      .child(
        note(
          "Draft a threshold increase of up to 0.3. The example protocol requires 20 pairs, two fewer false positives, zero extra good holds and zero check regressions. One replay, $0, five seconds.",
        ),
      )
      .child(
        row()
          .child(
            button(
              "explore-" + p.patternId,
              "Draft exploratory",
              (cx) => submit(cx, null),
              "",
              locked,
            ),
          )
          .child(
            button(
              "protocol-" + p.patternId,
              "Use example protocol",
              (cx) => submit(cx, data.illustration),
              "",
              locked,
            ),
          ),
      );
    body.child(card);
  }
  body.child(
    button(
      "examples",
      s.examples ? "Hide examples" : "Show two synthetic replays",
      (cx) => {
        s.examples = !s.examples;
        cx.notify();
      },
    ),
  );
  if (s.examples)
    for (const example of data.examples) replayView(v, body, example, true);
}
