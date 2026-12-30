import { theme } from "herdr";
import { label } from "../model.js";
import { changeActions, selectedChange, settings } from "./change-model.js";
import {
  groupTitle,
  panel,
  patchCard,
  metrics,
  quantity,
  configurationPair,
} from "./improve-ui.js";
import { workList, record, status, fact, workFooter } from "./work-ui.js";
import { instructionRows, unifiedRows } from "./diff-model.js";
import { coloredRows, diffText } from "./diff.js";
import { discoveryLinks, replayView } from "./replay.js";
import { followup } from "./revisions.js";
import {
  short,
  row,
  notice,
  text,
  note,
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
  if (s.rejecting && s.rejecting === changeActions(s)?.key) {
    patch(v, body, c);
    body
      .child(field("Why reject this change?", v.rejection, true, 84, {}))
      .child(
        notice(
          item.draft
            ? "The active threshold stays unchanged. This suggestion stays hidden until new supporting evidence arrives."
            : "The active builder stays unchanged. This decision is recorded for this comparison.",
        ),
      );
    return;
  }
  if (decision?.followup) activation(v, body, c, locked);
  else if (decision)
    body.child(
      notice(
        "Rejected by " +
          decision.actor +
          (decision.reason ? " · " + decision.reason : ""),
      ),
    );
  else if (item.stale || !item.available)
    body.child(
      notice(
        "The base changed or evidence is unavailable. Run a fresh comparison on the active revision.",
        "warning",
      ),
    );
  if (!decision && !item.draft)
    body.child(
      row()
        .justify_between()
        .child(
          status(
            c.ready ? "Eligible for owner review" : c.status,
            c.ready
              ? "done"
              : c.running
                ? "active"
                : item.report.verdict === "blocked"
                  ? "failed"
                  : "neutral",
          ),
        )
        .child(note(item.suite + "  ·  Offline builder")),
    );
  if (item.draft) threshold(v, body, c);
  else builder(v, body, c, locked);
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
}

function patch(v, body, c) {
  const { draft, plan } = c.item;
  if (draft) {
    const rows = unifiedRows(draft.patch).filter(
      (r) => r.kind === "added" || r.kind === "removed",
    );
    body.child(
      rows.length
        ? patchCard("factory.yaml", [
            { kind: "context", line: "  x-herdr:" },
            ...rows,
          ])
        : diffText("threshold-" + draft.digest, draft.patch),
    );
    return;
  }
  if (!plan) return;
  if (c.configurations) {
    const { baseline, candidate } = c.configurations;
    body.child(configurationPair(v, baseline, candidate));
    return;
  }
  if (c.instruction && v.state.fullInstructions !== c.id) {
    const last = plan.patch.before.trimEnd().split("\n").at(-1);
    body.child(
      patchCard(plan.patch.path, [
        { kind: "context", line: "  " + last },
        { kind: "added", line: "+ " + c.instruction },
      ]),
    );
  } else {
    const rows = instructionRows(plan.patch);
    body.child(
      panel("WHAT CHANGES")
        .child(text(plan.patch.path))
        .child(note("Before"))
        .child(coloredRows(rows.before))
        .child(note("After"))
        .child(coloredRows(rows.after)),
    );
  }
}

function activation(v, body, c, locked) {
  const s = v.state,
    d = c.decision,
    f = d.followup;
  const current =
    d.generation === s.data.generation && d.revision === s.data.activeRevision;
  const undo = s.data.improve.undo;
  const count = (r) => (r.count ? r.accepted + " of " + r.count : "—");
  const delta =
    f.before.count && f.after.count
      ? Math.round(
          100 *
            (f.after.accepted / f.after.count -
              f.before.accepted / f.before.count),
        )
      : null;
  body
    .child(
      notice(
        current
          ? "Approved for future runs. This checkout now uses revision " +
              short(d.revision) +
              "."
          : "Approved for generation " +
              d.generation +
              ". This revision is no longer current.",
        current ? "success" : "info",
        current ? theme().ansi2 : undefined,
      ),
    )
    .child(
      groupTitle(
        "Production follow-up",
        status(
          label(f.status),
          f.status === "pending"
            ? "waiting"
            : f.status === "regression"
              ? "failed"
              : "done",
        ),
      ),
    )
    .child(
      metrics(v, [
        ["Before", count(f.before), "First pass"],
        [
          "After",
          count(f.after),
          f.after.count ? "First pass" : "No reviewed runs",
        ],
        [
          "Observed effect",
          delta === null ? "—" : (delta > 0 ? "+" : "") + delta + " pp",
          delta === null ? "Awaiting evidence" : "First-pass change",
        ],
      ]),
    );
  const actions = row().child(
    button(
      "activation-history",
      "View history",
      (cx) => v.navigate(cx, "Revisions"),
      "",
      s.pending,
    ),
  );
  if (current && undo && undo.activation === d.digest)
    actions.child(
      button(
        "undo-activation",
        "Undo",
        (cx) => v.factoryAction(cx, "decision", undo),
        "",
        locked,
      ),
    );
  body.child(
    panel("ACTIVATION RECORD")
      .child(fact(v, "Change", c.title))
      .child(fact(v, "Generation", d.generation + "  ·  " + short(d.revision)))
      .child(fact(v, "Previous revision", short(d.previous)))
      .child(
        note(
          "Existing runs keep the revision they started with. Undo creates a new generation.",
        ),
      )
      .child(actions),
  );
  const evidence = panel("OBSERVATION WINDOW").child(
    note("Approved by " + d.actor),
  );
  followup(evidence, d);
  body.child(evidence);
}

function builder(v, body, c, locked) {
  const s = v.state,
    { item } = c,
    { report, plan } = item;
  patch(v, body, c);
  const checks = report.checkRegressions?.length ?? 0;
  body.child(
    metrics(v, [
      [
        "Held-out wins",
        report.wins + " of " + report.pairs,
        plan
          ? quantity(plan.limits.repetitions, "repeat") + " per arm"
          : quantity(report.ties, "tie"),
        report.wins ? theme().ansi2 : undefined,
      ],
      [
        "Regressions",
        report.losses,
        checks ? quantity(checks, "check regression") : "No check regressions",
        report.losses || checks ? theme().blocked : undefined,
      ],
      ["Model cost", "$" + report.costUsd.toFixed(2), "Offline comparison"],
    ]),
  );
  if (report.state === "budget")
    body.child(notice("Trial budget exhausted.", "warning"));
  const outcome = (arm) =>
    !arm ? "Unknown" : arm.acceptance ? "Passed" : "Failed";
  if (report.tasks.length)
    body.child(
      workList(
        report.tasks.map((trial) => {
          const result = trial.checkRegression
            ? "Check regression"
            : label(trial.result);
          const tone =
            trial.checkRegression || trial.result === "loss"
              ? "failed"
              : trial.result === "win"
                ? "done"
                : "neutral";
          const pair =
            "Baseline " +
            outcome(trial.baseline).toLowerCase() +
            "  ·  Candidate " +
            outcome(trial.candidate).toLowerCase();
          return record(v, trial.id, pair, status(result, tone));
        }),
      ),
    );
  if (plan)
    body.child(
      note(
        plan.configurations
          ? label(plan.worker) +
              " on revision " +
              short(plan.baseline) +
              ". Scored by hidden tests. Offline evidence does not measure either model."
          : "Offline evidence only. Rollback target " +
              short(plan.baseline) +
              ". These results do not measure live Codex performance.",
      ),
    );
  const card = panel("OFFLINE COMPARISON")
    .child(text(item.id + " · " + label(report.verdict)))
    .child(
      note(
        c.summary +
          " · " +
          report.incomplete +
          " incomplete · " +
          report.mixed +
          " mixed",
      ),
    );
  if (report.pairs)
    card.child(
      note(
        "Hidden tests passed · " +
          Math.round(report.baselineRate * 100) +
          "% → " +
          Math.round(report.candidateRate * 100) +
          "% of paired tasks",
      ),
    );
  if (c.instruction)
    card.child(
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

function threshold(v, body, c) {
  const s = v.state,
    { draft: d, comparisons } = c.item,
    rules = d.protocol;
  const report = comparisons.find((r) => r.digest === s.comparison);
  if (report) comparison(v, body, report, rules);
  patch(v, body, c);
  const card = panel("DISCOVERY")
    .child(text(d.diagnosis))
    .child(note(d.expectedEffect))
    .child(note(d.costRisk));
  discoveryLinks(v, card, d, d.digest);
  body.child(card);
  if (!comparisons.length)
    body.child(
      note("Only later tasks count. The first replay may have no pairs."),
    );
  if (comparisons.length) {
    const tabs = row();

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

function comparison(v, body, r, rules) {
  const shortfall = (rules?.minPairs ?? 0) - r.pairs;
  if (r.status === "inconclusive" && shortfall > 0)
    body.child(
      notice(
        r.pairs +
          " of " +
          rules.minPairs +
          " pairs available. Collect " +
          quantity(shortfall, "more reviewed task") +
          " before approval.",
        "warning",
      ),
    );
  else if (r.reasons.length) body.child(notice(r.reasons.join(" "), "warning"));
  else
    body.child(
      status(label(r.status), r.status === "eligible" ? "done" : "neutral"),
    );
  const before = r.baseline.falsePositives,
    after = r.candidate.falsePositives;
  body.child(
    metrics(v, [
      [
        "False positives",
        before + " → " + after,
        before - after + " fewer",
        before > after ? theme().ansi2 : undefined,
      ],
      [
        "Extra good holds",
        r.regressions.length,
        rules ? "Limit " + rules.maxExtraHolds : "Exploratory",
      ],
      [
        "Check regressions",
        r.checkRegressions.length,
        rules ? "Limit 0" : "Exploratory",
      ],
    ]),
  );
  const card = panel("DECISION TABLE");
  const action = (b) => (b ? "Recommend" : "Hold");
  for (const d of r.decisions.filter((d) => d.before !== d.after))
    card.child(
      fact(
        v,
        "Score " + d.value.toFixed(1) + " · " + label(d.outcome),
        action(d.before) + " → " + action(d.after),
      ),
    );
  if (r.pairs > r.changed.length)
    card.child(
      fact(
        v,
        quantity(r.pairs - r.changed.length, "other task"),
        "Unchanged recommendations",
      ),
    );
  if (!r.pairs) card.child(note("No held-out pairs yet."));
  body
    .child(card)
    .child(
      note(
        "Existing reports are preserved. Compare again when more production outcomes arrive.",
      ),
    );
}

export function changeFooter(v) {
  const s = v.state,
    actions = changeActions(s);
  if (!actions) return null;
  const { key, approve } = actions,
    locked = !controls(v) || s.loading;
  const buttons = row(),
    rejecting = s.rejecting === key;
  const c = selectedChange(s);
  let hint = approve
    ? "Local checkout only"
    : c.configurations
      ? "Change the builder in Factory to use a result"
      : "Not eligible for approval";
  if (rejecting) {
    const length = v.rejection.value().trim().length;
    hint = length > 2048 ? "2,048 characters maximum" : "No revision change";
    buttons
      .child(
        button(
          "cancel-rejection",
          "Cancel",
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
          locked || !length || length > 2048,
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
    if (c.item.draft && !s.review) {
      if (!approve) {
        const latest = c.item.comparisons.at(-1);
        hint = !latest
          ? "No change until approval"
          : latest.status === "inconclusive"
            ? "Insufficient evidence"
            : label(latest.status);
      }
      buttons.child(
        button(
          "compare",
          "Compare held-out cases",
          (cx) => v.submit(cx, { command: "compare", proposal: c.id }),
          approve ? "" : "primary",
          locked,
        ),
      );
    }
    if (approve)
      buttons.child(
        button(
          "approve-change",
          "Review improvement",
          (cx) => v.decideChange(cx, key, "approve"),
          "primary",
          locked,
        ),
      );
  }
  return workFooter(
    v,
    note(s.pending ? "Saving…" : !s.online ? "Offline" : hint),
    buttons,
  );
}

function builderProtocol(v, body, item) {
  const plan = item.plan,
    card = section("PROTOCOL AND REVISIONS");
  const { limits } = plan,
    rules = limits.protocol;
  card
    .child(
      path(
        (plan.configurations
          ? "Revision " + plan.baseline
          : "Base and undo target " +
            plan.baseline +
            "\nCandidate " +
            plan.candidate) +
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
  if (rules && !plan.configurations)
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
  const trials = new Map(
    (item.provenance ?? []).map((p) => [p.configuration.name, p]),
  );
  for (const { worker, configuration, scorer } of trials.values())
    card.child(
      note(
        "Recorded · " +
          worker +
          " · " +
          configuration.name +
          " · " +
          settings(configuration) +
          " · " +
          scorer.name,
      ),
    );
  body.child(card);
}
