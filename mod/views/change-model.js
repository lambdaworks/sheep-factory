import { currentChange, label } from "../model.js";

export function appendedInstruction(patch) {
  if (
    !patch?.after ||
    !patch.before ||
    !patch.after.startsWith(patch.before + "\n")
  )
    return null;
  const line = patch.after.slice(patch.before.length).trim();
  return line && !line.includes("\n") && line.length <= 160 ? line : null;
}

export const settings = ({ harness: h }) =>
  h.model + " · " + (h.reasoningLevel ?? "default") + " reasoning";

export function changes(data) {
  const { proposals, benchmarks, history = [] } = data.improve;
  return [...proposals, ...benchmarks].map((item) => {
    const d = item.draft,
      plan = item.plan;
    const instruction = appendedInstruction(plan?.patch);
    const report = d ? item.comparisons.at(-1) : item.report;
    const decision = item.decision || item.rejection;
    const undone =
      decision?.kind === "approve" &&
      history.some(
        (h) => h.kind === "undo" && h.activation === decision.digest,
      );
    const running = report?.state === "running";
    const target = {
      kind: d ? "threshold" : "benchmark",
      id: d ? d.digest : item.id,
      comparison: d ? report?.digest : item.digest,
    };
    const ready =
      !decision &&
      !running &&
      !item.stale &&
      item.available &&
      item.approval?.comparison === target.comparison &&
      !!target.comparison &&
      currentChange(data, target);
    const status = decision
      ? undone
        ? "Undone"
        : decision.kind === "approve"
          ? "Approved"
          : "Rejected"
      : running
        ? "Running"
        : item.stale
          ? "Stale"
          : !item.available
            ? "Unavailable"
            : ready
              ? "Ready for review"
              : !report
                ? "Draft"
                : label(d ? report.status : report.verdict);
    return {
      ...target,
      item,
      ready,
      running,
      status,
      decision,
      instruction,
      configurations: plan?.configurations,
      title: d
        ? d.title
        : plan?.configurations
          ? plan.configurations.baseline.name +
            " and " +
            plan.configurations.candidate.name +
            " · " +
            item.suite
          : instruction || item.suite + " · " + item.id,
      type: d
        ? "Shadow threshold"
        : plan?.configurations
          ? "Builder configuration"
          : plan?.patch.path.includes("/skills/")
            ? "Builder skill"
            : "Builder instructions",
      summary: !report
        ? "No replays yet"
        : d
          ? report.pairs +
            " pairs · False positives " +
            report.baseline.falsePositives +
            " → " +
            report.candidate.falsePositives +
            " · Good changes held " +
            report.baseline.goodHeld +
            " → " +
            report.candidate.goodHeld
          : report.pairs +
            " offline pairs · " +
            report.wins +
            " wins · " +
            report.losses +
            " losses · " +
            report.ties +
            " ties",
      quality:
        decision?.kind === "approve"
          ? {
              revision: decision.revision,
              taskType: decision.policy.taskType,
              evaluator: decision.policy.evaluator,
            }
          : d
            ? {
                revision: d.revision,
                taskType: d.taskType,
                evaluator: d.evaluator,
              }
            : plan && {
                revision: plan.baseline,
                taskType: plan.limits.taskFamily,
              },
    };
  });
}

export function selectedChange(s) {
  if (!s.data?.improve || s.selected || (!s.proposal && !s.benchmark))
    return null;
  const entry = changes(s.data).find((c) =>
    c.kind === "threshold" ? c.id === s.proposal : c.id === s.benchmark,
  );
  if (
    !entry ||
    (s.review &&
      (entry.kind !== s.review.kind ||
        entry.id !== s.review.id ||
        !currentChange(s.data, s.review) ||
        entry.comparison !== s.review.comparison))
  )
    return null;
  return entry;
}

export function changeActions(s) {
  const c = selectedChange(s);
  if (
    !c ||
    c.decision ||
    c.running ||
    !c.item.available ||
    c.item.stale ||
    (s.comparison ?? null) !== (c.comparison ?? null)
  )
    return null;
  const reject = c.item.draft
    ? { command: "reject", proposal: c.id }
    : {
        command: "rejectBenchmark",
        experiment: c.id,
        proposal: c.item.decisionKey,
        comparison: c.comparison,
      };
  const approve = c.ready ? c.item.approval : null;
  const key = JSON.stringify([
    c.kind,
    c.id,
    c.comparison,
    s.data.projectId,
    s.data.generation,
    approve?.requestId,
  ]);
  return { key, reject, approve };
}

export function changeTitle(s) {
  if (s.investigation) return "Shadow threshold";
  const c = selectedChange(s);
  if (!c) return "Review change";
  if (s.rejecting)
    return c.item.draft
      ? "Reject threshold change"
      : c.configurations
        ? "Reject comparison"
        : "Reject builder change";
  if (c.decision?.followup) return "Activation follow-up";
  if (c.item.draft)
    return s.comparison ? "Held-out comparison" : "Shadow threshold";
  return c.title;
}
