import { theme } from "herdr";
import { label } from "../model.js";
import { changeActions } from "./change-model.js";
import { instructionRows } from "./diff-model.js";
import { coloredRows, diffText } from "./diff.js";
import { discoveryLinks, replayView } from "./replay.js";
import { followup } from "./revisions.js";
import {
  short,
  row,
  stack,
  text,
  note,
  heading,
  section,
  button,
  field,
  path,
  controls,
} from "./shared.js";

export function qualityLink(v, id, filters) {
  return button(
    "quality-" + id,
    "View quality",
    (cx) => v.openQuality(cx, filters),
    "",
    v.state.pending,
  );
}

export function changeDetail(v, body, c) {
  const s = v.state,
    { item, decision } = c;
  const locked = !controls(v) || s.loading;
  body.child(heading(c.title)).child(note(c.type + " · " + c.status));
  if (decision) {
    const card = section("OWNER DECISION").child(
      text(
        (decision.kind === "approve" ? "Approved" : "Rejected") +
          " by " +
          decision.actor +
          (decision.reason ? " · " + decision.reason : ""),
      ),
    );
    if (decision.followup) {
      card.child(
        note("Production follow-up · Generation " + decision.generation),
      );
      followup(card, decision);
    }
    body.child(card);
  } else if (item.stale || !item.available)
    body.child(
      text(
        "The base changed or evidence is unavailable. Run a fresh comparison on the active revision.",
        theme().blocked,
      ),
    );
  if (c.quality)
    body.child(
      row()
        .child(qualityLink(v, c.id, c.quality))
        .child(
          note(
            "Production · " +
              (decision?.kind === "approve" ? "Approved" : "Base") +
              " revision " +
              short(c.quality.revision),
          ),
        ),
    );
  if (item.draft) return threshold(v, body, c, locked);
  const { report, plan } = item;
  if (plan) {
    const patch = section("WHAT CHANGES").child(text(plan.patch.path));
    if (c.instruction)
      patch
        .child(coloredRows([{ kind: "added", line: "+ " + c.instruction }]))
        .child(
          row().child(
            button(
              "show-instructions",
              s.fullInstructions === c.id ? "Hide full text" : "Show full text",
              (cx) => {
                s.fullInstructions = s.fullInstructions === c.id ? null : c.id;
                cx.notify();
              },
            ),
          ),
        );
    if (!c.instruction || s.fullInstructions === c.id) {
      const rows = instructionRows(plan.patch);
      patch
        .child(note("Before"))
        .child(coloredRows(rows.before))
        .child(note("After"))
        .child(coloredRows(rows.after));
    }
    body.child(patch);
  }
  const card = section(
    "OFFLINE COMPARISON   /   " + item.id + " · " + label(report.verdict),
  )
    .child(text(c.summary))
    .child(
      note(
        report.incomplete +
          " incomplete · " +
          report.mixed +
          " mixed · $" +
          report.costUsd +
          " model cost",
      ),
    );
  card.child(
    note("These offline results do not measure live Codex performance."),
  );
  if (report.pairs)
    card.child(
      text(
        "Hidden tests passed · " +
          Math.round(report.baselineRate * 100) +
          "% → " +
          Math.round(report.candidateRate * 100) +
          "% of paired tasks",
      ),
    );
  if (report.state === "budget") card.child(note("Trial budget exhausted."));
  const outcome = (arm) =>
    !arm ? "Unknown" : arm.acceptance ? "Passed" : "Failed";
  for (const trial of report.tasks) {
    const pair =
      trial.baseline || trial.candidate
        ? outcome(trial.baseline) + " → " + outcome(trial.candidate)
        : label(trial.result);
    card.child(
      row()
        .justify_between()
        .child(text(trial.id))
        .child(
          text(
            pair + (trial.checkRegression ? " · Check regression" : ""),
            trial.checkRegression || trial.result === "loss"
              ? theme().blocked
              : trial.result === "win"
                ? theme().done
                : theme().foreground,
          ),
        ),
    );
  }
  if (c.running)
    card.child(
      button(
        "cancel-benchmark-" + c.id,
        "Cancel benchmark",
        (cx) => v.submit(cx, { command: "cancelBenchmark", experiment: c.id }),
        "danger",
        locked,
      ),
    );
  else if (s.comparison !== c.comparison)
    card.child(
      button("latest-benchmark", "Open updated result", (cx) =>
        v.openEvidence(cx, c),
      ),
    );
  body.child(card);
  if (plan) builderProtocol(v, body, item);
}

function threshold(v, body, c, locked) {
  const s = v.state,
    { draft: d, comparisons } = c.item,
    rules = d.protocol;
  const card = section("WHAT CHANGES")
    .child(text(d.diagnosis))
    .child(diffText("threshold-" + d.digest, d.patch))
    .child(note(d.expectedEffect))
    .child(note(d.costRisk));
  discoveryLinks(v, card, d, d.digest);
  body.child(card);
  if (!s.review && !c.decision && !c.item.stale && c.item.available)
    body.child(
      row()
        .child(
          button(
            "compare",
            "Compare held-out cases",
            (cx) => v.submit(cx, { command: "compare", proposal: d.digest }),
            comparisons.length ? "" : "primary",
            locked || !!s.rejecting,
          ),
        )
        .child(
          note("Only later tasks count. The first replay may have no pairs."),
        ),
    );
  if (comparisons.length) {
    const tabs = row();
    const report = comparisons.find((r) => r.digest === s.comparison);
    comparisons.forEach((r, i) =>
      tabs.child(
        button(
          "history-" + r.digest,
          "Replay " + (i + 1) + " · " + r.pairs + " pairs",
          (cx) => v.openEvidence(cx, c, r.digest),
          report === r ? "selected" : "",
          s.pending,
        ),
      ),
    );
    body.child(tabs);
    if (report?.digest !== c.comparison)
      body.child(note("Select the latest replay to review this change."));
    if (report) {
      body.child(note(report.at + " · " + short(report.digest)));
      replayView(v, body, report);
    }
  }
  const details = section("PROTOCOL AND REVISIONS").child(
    text(
      rules
        ? `Minimum ${rules.minPairs} pairs · ${rules.minReduction} fewer false positives · up to ${rules.maxExtraHolds} new good holds · no check regressions · ${rules.timeoutMs} ms · $${rules.costCeilingUsd} ceiling`
        : "Exploratory only. No project protocol was selected.",
    ),
  );
  if (rules)
    details.child(
      note(
        "Monitor the latest " +
          (rules.observationWindow ?? rules.minPairs) +
          " production tasks of type " +
          d.taskType +
          ". Flag extra good holds above the limit or any failed check.",
      ),
    );
  body.child(
    details.child(
      path(
        "Base and undo target " +
          d.revision +
          "\nCandidate " +
          d.candidate +
          (s.comparison ? "\nComparison " + s.comparison : ""),
        v.narrow,
      ),
    ),
  );
}

export function changeFooter(v) {
  const s = v.state,
    actions = changeActions(s);
  if (!actions) return null;
  const { key, approve } = actions,
    locked = !controls(v) || s.loading;
  const box = stack().bg(theme().chrome).px(14).py(9),
    bar = row().justify_between(),
    buttons = row();
  const rejecting = s.rejecting === key;
  if (rejecting) {
    box.child(field("Why reject this change?", v.rejection));
    buttons
      .child(
        button(
          "cancel-rejection",
          "Back to review",
          (cx) => v.cancelRejection(cx),
          "",
          s.pending,
        ),
      )
      .child(
        button(
          "confirm-rejection",
          "Reject change",
          (cx) => v.decideChange(cx, key, "reject"),
          "danger",
          locked ||
            !v.rejection.value().trim() ||
            v.rejection.value().trim().length > 2048,
        ),
      );
  } else {
    buttons.child(
      button(
        "reject-change",
        "Reject",
        (cx) => v.decideChange(cx, key, "start"),
        "danger",
        locked,
      ),
    );
    if (approve)
      buttons.child(
        button(
          "approve-change",
          "Approve for future runs",
          (cx) => v.decideChange(cx, key, "approve"),
          "primary",
          locked,
        ),
      );
  }
  const hint = s.pending
    ? "Saving…"
    : !s.online
      ? "Offline"
      : rejecting
        ? "Reason required · 2,048 characters max"
        : approve
          ? "Future runs only"
          : "Not eligible for approval";
  return box.child(bar.child(note(hint)).child(buttons));
}

function builderProtocol(v, body, item) {
  const plan = item.plan,
    card = section("PROTOCOL AND REVISIONS");
  const { limits } = plan,
    rules = limits.protocol;
  card
    .child(
      path(
        "Base and undo target " +
          plan.baseline +
          "\nCandidate " +
          plan.candidate +
          "\nComparison " +
          item.digest,
        v.narrow,
      ),
    )
    .child(
      note(
        "Offline Node builder · " +
          plan.environment.node +
          " · " +
          limits.repetitions +
          " repeats · " +
          limits.timeoutMs +
          " ms per trial · $" +
          limits.costCeilingUsd +
          " model ceiling",
      ),
    )

    .child(
      text(
        rules
          ? "Minimum " +
              rules.minPairs +
              " pairs · gain " +
              rules.minGain * 100 +
              " percentage points · up to " +
              rules.maxLosses +
              " losses · zero check regressions"
          : "Exploratory only",
      ),
    );
  if (rules)
    card.child(
      note(
        "Follow up on the latest " +
          (rules.observationWindow ?? rules.minPairs) +
          " production tasks of type " +
          limits.taskFamily +
          ". Flag more than " +
          rules.maxLosses +
          " confirmed defects or any failed check.",
      ),
    );
  for (const task of plan.tasks)
    card.child(
      note(task.id + " · " + task.prompt + " · " + short(task.commit)),
    );
  body.child(card);
}
