import { frame as improve } from "./capture-improve.js";
import { frame as work } from "./capture-work.js";
export const prefix = "V",
  count = 5;

const builder = (reasoningLevel) => ({
  type: "codex",
  model: "gpt-6.2-sol",
  reasoningLevel,
});
const pair = [
  { name: "standard", harness: builder("medium") },
  { name: "careful", harness: builder("high") },
];
const build = { stage: "build", worker: "builder", attempt: 2 };
const review = { stage: "review", worker: "reviewer", attempt: 2 };
const local = { status: "scored", model: "herdr-checks-v1", latencyMs: 2 };

function runScores(v, cx) {
  work(v, cx, 11);
  const r = v.state.data.detail;
  Object.assign(r, {
    state: "accepted",
    attempt: 2,
    canAccept: false,
    quality: {
      gates: [],
      corrections: [],
      evidence: [],
      scores: [
        {
          ...local,
          name: "Delivery",
          label: "clean",
          passed: true,
          rationale:
            "Independent checks passed and the review has no blocking findings.",
        },
        {
          ...local,
          name: "Patch checks",
          label: "clean",
          passed: true,
          result: { kind: "stage", ...build },
          rationale:
            "The new regression test fails on the original code and passes on this patch.",
        },
        {
          status: "scored",
          model: "gpt-6.2-sol",
          latencyMs: 4200,
          name: "Review depth",
          label: "shallow",
          passed: false,
          result: { kind: "worker", ...review },
          rationale:
            "The review names the changed files but skips the reconnect case.",
        },
      ],
    },
  });
  v.updateRun(r);
  v.run.tab = "history";
}

function plan(maxTrials) {
  return {
    suite: "builder-models",
    revision: "a17c30f94e",
    configurations: pair,
    tasks: 2,
    repetitions: 2,
    expectedTrials: 8,
    maxTrials,
    timeoutMs: 60000,
    costCeilingUsd: 1,
    expectedCostUsd: 0,
  };
}

export function frame(v, cx, i) {
  if (i === 1) runScores(v, cx);
  else {
    v.state.selected = null;
    improve(v, cx, [2, 6, 6, 7][i - 2]);
    const { improve: a, quality } = v.state.data;
    const results = (n, target) => Array.from({ length: n }, () => target);
    if (i === 2)
      quality.scorers = [
        ["Delivery", "task", 7, 9, results(9, {})],
        ["Patch checks", "stage", 8, 9, results(9, build)],
        ["Review depth", "worker", 3, 4, results(9, review)],
      ].map(([name, kind, passed, scored, results]) => ({
        name,
        kind,
        passed,
        scored,
        results,
      }));
    if (i === 3 || i === 4) {
      a.benchmarks = [];
      a.configurations = [plan(i === 3 ? 8 : 6)];
    }
    if (i === 5) {
      v.state.page = "Experiments";
      const [b] = a.benchmarks;
      const { patch: _, ...rest } = b.plan;
      const task = (id, before, result) => ({
        id,
        result,
        baseline: { acceptance: before },
        candidate: { acceptance: true },
      });
      Object.assign(b, {
        suite: "builder-models",
        approval: null,
        plan: {
          ...rest,
          baseline: "a17c30f94e",
          worker: "builder",
          configurations: { baseline: pair[0], candidate: pair[1] },
        },
        provenance: pair.map((configuration) => ({
          worker: "builder",
          configuration,
          scorer: { name: "node-test-tap-v1" },
        })),
        report: {
          ...b.report,
          verdict: "exploratory",
          wins: 1,
          ties: 1,
          baselineRate: 0.5,
          tasks: [
            task("Lost acknowledgement", false, "win"),
            task("Overlapping retries", true, "tie"),
          ],
        },
      });
    }
  }
  v.prepareRows(cx);
  cx.notify();
}
