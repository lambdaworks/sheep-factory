import data from "./data.js";
import { changeActions } from "./views/change-model.js";
export const prefix = "I",
  count = 9;
export function frame(v, cx, i) {
  const d = JSON.parse(JSON.stringify(data)),
    a = d.improve,
    s = v.state;
  Object.assign(s, {
    data: d,
    online: true,
    loading: false,
    page: i === 2 || i === 3 ? "Quality" : i === 6 ? "Experiments" : "Improve",
    metric: i === 3 ? "falsePositives" : null,
    investigation: i === 4 ? "test" : null,
    benchmark: i === 7 || i === 8 ? "finished" : null,
    proposal: i === 5 || i === 9 ? "draft" : null,
    comparison: null,
    rejecting: null,
  });
  Object.assign(d, {
    root: "/tmp/reminders",
    generation: 2,
    activeRevision: "6abc103fd2",
  });
  d.runs = d.quality.cases.map((c, j) => ({
    runId: c.runId,
    title:
      ["Prevent duplicate reminders", "Keep a single entry after reconnect"][
        j
      ] || c.runId,
    state: "accepted",
  }));
  d.changes = d.changes.slice(1);
  a.monitor.target = 9.1;
  Object.assign(a.patterns[0], {
    affectedFraction: 2 / 9,
    reason: "Recommendations missed a retry defect",
    support: ["case-1", "case-2"],
    falsePositives: ["case-1", "case-2"],
    counterexamples: a.examples[0].decisions.slice(2).map((x) => x.id),
  });
  const [b, running] = a.benchmarks;
  b.suite = "retry-behavior";
  b.plan.baseline = "25910d3bd7";
  const before = "Keep the first reminder for each stable ID.";
  b.plan.patch = {
    path: "workers/builder/skills/retry/SKILL.md",
    before,
    after: before + "\nCover retries after the client reconnects.",
  };
  b.report.tasks = ["Lost acknowledgement", "Overlapping retries"].map(
    (id) => ({
      id,
      result: "win",
      baseline: { acceptance: false },
      candidate: { acceptance: true },
    }),
  );
  const threshold = a.proposals[0];
  if (i !== 5 && i !== 9) a.proposals = [];
  else {
    threshold.approval = null;
    s.comparison = "report";
    if (i === 5)
      threshold.comparisons = [
        { ...a.examples[0], digest: "report", at: "2026-12-16" },
      ];
  }
  if (i === 6) {
    b.id = d.changes[0].id = "Retry behavior";
    const blocked = {
      ...b,
      id: "Timezone preservation",
      suite: "zone-offsets",
      approval: null,
      report: { ...b.report, verdict: "blocked", wins: 0, losses: 1 },
    };
    running.id = "Empty title handling";
    running.suite = "empty-title";
    running.plan = { ...b.plan, order: [1, 2, 3, 4] };
    running.report.tasks[1].missing = [3, 4];
    a.benchmarks = [b, blocked, running];
  } else a.benchmarks = [b];
  if (s.benchmark) s.comparison = "result";
  if (i === 8) {
    const event = a.history[0];
    Object.assign(event, {
      digest: "activation",
      previous: b.plan.baseline,
      revision: d.activeRevision,
      followup: {
        status: "pending",
        minimum: 9,
        before: { accepted: 7, count: 9, failedChecks: [] },
        after: { accepted: 0, count: 0, failedChecks: [] },
        alerts: [],
      },
    });
    b.decision = event;
    a.undo.activation = event.digest;
    d.changes = [];
  }
  if (i === 9) {
    s.rejecting = changeActions(s).key;
    v.rejection.set_value(
      "The comparison holds correct changes and misses both defects.",
    );
  }
  v.prepareRows(cx);
  cx.notify();
}
