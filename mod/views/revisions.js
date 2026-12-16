import { theme } from "herdr";
import { label } from "../model.js";
import {
  short,
  text,
  note,
  heading,
  section,
  button,
  field,
  path,
} from "./shared.js";

export function revisionView(v, body, data, locked) {
  const active = section("LOCAL FACTORY   /   GENERATION " + data.generation)
    .child(heading("Active revision · " + short(data.activeRevision)))
    .child(note("Latest import · " + short(data.latestImport)))
    .child(
      note(
        "Approval and undo affect future runs in this checkout. Existing runs keep their revisions.",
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
    if (f) {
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
    body.child(card);
  }
}

export function approvalButton(v, request, locked) {
  return button(
    "approve-" + request.comparison,
    "Approve for future runs",
    (cx) => v.submit(cx, request),
    "primary",
    locked,
  );
}

export function benchmarkDecision(v, card, item, locked) {
  const { plan, id, decision, report } = item,
    s = v.state;
  const open = s.benchmark === id;
  card.child(
    button("open-" + id, open ? "Hide change" : "Review change", (cx) => {
      s.benchmark = open ? null : id;
      v.rejection.set_value("");
      cx.notify();
    }),
  );
  if (!open) return;
  const { limits, patch } = plan,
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
    .child(text(patch.path))
    .child(
      path("Before\n" + patch.before + "\nAfter\n" + patch.after, v.narrow),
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
      note(
        "Live Codex performance and cost are unmeasured. Approval changes builder instructions for future deliveries.",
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
  if (decision)
    card.child(
      text(
        (decision.kind === "approve" ? "Approved" : "Rejected") +
          " by " +
          decision.actor +
          (decision.reason ? " · " + decision.reason : ""),
      ),
    );
  else if (report.state !== "running") {
    if (item.stale || !item.available)
      card.child(
        text(
          "The base changed or is unavailable. Run a new comparison on the active revision.",
          theme().blocked,
        ),
      );
    if (item.approval) card.child(approvalButton(v, item.approval, locked));
    card.child(field("Rejection reason", v.rejection)).child(
      button(
        "reject-" + id,
        "Reject change",
        (cx) => {
          const reason = v.rejection.value().trim();
          if (!reason) {
            s.notice = "Enter a rejection reason.";
            v.rejection.focus();
            cx.notify();
            return;
          }
          v.submit(cx, {
            command: "rejectBenchmark",
            experiment: id,
            proposal: item.planDigest,
            comparison: item.digest,
            reason,
          });
        },
        "danger",
        locked,
      ),
    );
  }
}
