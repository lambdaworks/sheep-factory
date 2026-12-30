import { examples, illustration } from "../../src/improve/replay.ts";
import { summarize, type Case } from "../../src/quality/report.ts";

export function panelData() {
  const cases: Case[] = [
    {
      runId: "fix",
      taskType: "Bug fix",
      started: "2026-12-16",
      revision: "b".repeat(64),
      cohort: "production",
      evaluator: "checks-v1",
      state: "await_owner",
      attempts: 1,
      costs: [0],
      gates: [{ attempt: 1, gateId: "gate", digest: "candidate" }],
      corrections: [],
    },
  ];
  const sample = examples();
  const pattern = {
    patternId: "test",
    taskType: "Bug fix",
    reason: "duplicate saves",
    support: ["case-1"],
    falsePositives: ["case-1"],
    counterexamples: ["case-4"],
    missing: [],
    unscored: [],
    discovery: sample[0].decisions,
    affectedFraction: 1 / 9,
    population: 9,
  };
  return {
    changes: [
      {
        kind: "threshold",
        id: "draft",
        comparison: "report",
        title: "Raise threshold",
      },
      {
        kind: "benchmark",
        id: "finished",
        comparison: "result",
        title: "Records",
      },
    ],
    scheduleCounts: { total: 1, enabled: 0 },
    improve: {
      activeRevision: "a".repeat(64),
      generation: 2,
      monitor: { threshold: 8.8, reviewed: 10, labeled: 9, revision: "rev" },
      undo: { previous: "b".repeat(64) },
      history: [
        {
          kind: "approve",
          actor: "Owner",
          at: "now",
          previous: "base",
          revision: "next",
          generation: 2,
          proposal: "draft",
          comparison: "report",
          policy: { taskType: "Fix", evaluator: "checks-v1" },
          followup: {
            status: "regression",
            minimum: 2,
            before: { count: 2, accepted: 1, failedChecks: [] },
            after: { count: 2, accepted: 2, failedChecks: [] },
            alerts: [
              {
                reason: "Additional good changes held",
                cases: ["example"],
                limit: 0,
              },
            ],
          },
        },
      ],
      benchmarks: [
        {
          id: "finished",
          suite: "records",
          available: true,
          planDigest: "draft",
          decisionKey: "draft-finished",
          digest: "result",
          approval: { comparison: "result" },
          plan: {
            generation: 2,
            baseline: "base",
            candidate: "next",
            patch: { path: "SKILL.md", before: "Original", after: "New" },
            environment: { node: process.version },
            limits: {
              taskFamily: "Fix",
              repetitions: 2,
              timeoutMs: 100,
              costCeilingUsd: 0,
              protocol: { minPairs: 2, minGain: 0.5, maxLosses: 0 },
            },
            tasks: [
              { id: "retry", prompt: "Fix retry", commit: "a".repeat(40) },
            ],
          },
          report: {
            state: "complete",
            verdict: "eligible",
            pairs: 2,
            wins: 2,
            losses: 0,
            ties: 0,
            mixed: 0,
            incomplete: 0,
            costUsd: 0,
            baselineRate: 0,
            candidateRate: 1,
            tasks: [{ id: "retry", result: "win" }],
          },
        },
        {
          id: "record-policy",
          suite: "records",
          report: {
            verdict: "running",
            state: "running",
            pairs: 1,
            wins: 1,
            losses: 0,
            ties: 0,
            mixed: 0,
            incomplete: 1,
            costUsd: 0,
            baselineRate: 0,
            candidateRate: 1,
            tasks: [
              { id: "retry", result: "win" },
              { id: "contacts", result: "incomplete" },
            ],
          },
        },
      ],
      patterns: [pattern],
      examples: sample,
      illustration,
      proposals: [
        {
          available: true,
          approval: { comparison: "report" },
          draft: {
            ...pattern,
            digest: "draft",
            revision: "rev",
            candidate: "next",
            title: "Raise threshold",
            diagnosis: "Duplicate saves",
            costRisk: "Extra holds",
            expectedEffect: "Fewer recommendations",
            patch:
              "--- a/factory.yaml\n+++ b/factory.yaml\n@@ -6 +6 @@\n-  shadowThreshold: 8.8\n+  shadowThreshold: 9.1",
            protocol: illustration,
          },
          comparisons: [
            { ...sample[1], digest: "report", at: "now", excluded: [] },
          ],
        },
      ],
    },
    quality: { ...summarize(cases), cases, filters: { cohort: "production" } },
    machine: "Local Mac",
    root: "/tmp/project",
    base: "a".repeat(40),
    activeRevision: "b".repeat(64),
    revisions: [
      { digest: "b".repeat(64) },
      { digest: "base", imported: "2026-12-16" },
    ],
    graph: {
      name: "Reminder fixes",
      revision: "b".repeat(64),
      ready: true,
      settings: {
        maxAttempts: 3,
        checks: [{ id: "node-test", argv: ["node", "--test"] }],
      },
      scorer: {
        name: "Task",
        model: "herdr-checks-v1",
        samplingRate: 100,
        passingScore: 0.8,
        source: "scorers/delivery/scorer.md",
      },
      stages: ["foreman", "builder", "reviewer"].map((worker, index) => ({
        name: ["scope", "implement", "review"][index],
        worker,
        role: worker,
        mode: index ? "child" : "inline",
        model: "gpt-5",
        reasoning: "medium",
        harness: "codex",
        workerSource: "workers/" + worker + "/worker.md",
        prompt: "Fix",
        promptSource: "factory.yaml",
        skills: {
          retry:
            index === 1
              ? "workers/builder/skills/retry/SKILL.md"
              : "skills/retry/SKILL.md",
        },
        gates: {
          disposition: {
            prompt: "Inspect checks",
            outputs: "Accept or request changes",
          },
        },
        to: [
          { stage: "implement", when: "Rework" },
          { stage: "end", when: "Decision" },
        ],
      })),
      sources: [
        "factory.yaml",
        "skills/retry/SKILL.md",
        "workers/builder/skills/retry/SKILL.md",
        "scorers/delivery/scorer.md",
        "src/" + "verylong".repeat(25) + ".ts",
      ],
    },
    refreshed: new Date().toISOString(),
    runs: [
      {
        runId: "fix",
        state: "await_owner",
        revision: "b".repeat(64),
        updated: new Date().toISOString(),
        started: new Date().toISOString(),
        title: "Retry saves",
        attempt: 1,
        stage: "review",
      },
    ],
    detail: {
      runId: "fix",
      state: "await_owner",
      stage: "review",
      attempt: 1,
      limit: 3,
      task: { task: "Fix retry", acceptance: "One save" },
      version: 7,
      revision: "b".repeat(64),
      base: "e".repeat(40),
      adapter: "codex",
      canAccept: true,
      candidate: {
        digest: "c".repeat(64),
        diff: "diff --git a/save.js b/save.js\n--- a/save.js\n+++ b/save.js\n@@ -1 +1 @@\n-save()\n+saveOnce()",
      },
      gate: {
        gateId: "review",
        candidateDigest: "c".repeat(64),
        evidenceDigest: "d".repeat(64),
      },
      review: { summary: "Reviewed", findings: [] },
      regression: { exit: 1 },
      check: { exit: 0 },
      events: [
        {
          version: 1,
          event: "launched",
          occurred: new Date().toISOString(),
          terminal: "t123",
        },
      ],
    },
  };
}

export function improveQuality() {
  const cases: Case[] = examples()[0].decisions.map((entry, i) => ({
    runId: entry.id,
    revision: "25910d3bd7",
    taskType: "Bug fix",
    cohort: "production",
    evaluator: "Shadow",
    started: "2026-12-16",
    attempts: 1,
    state: "accepted",
    costs: [0],
    corrections: [],
    gates: [
      {
        attempt: 1,
        gateId: entry.id,
        digest: entry.digest,
        action: i < 2 ? "rework" : "accept",
        reasonKind: i < 2 ? "defect" : undefined,
        reason: [
          "Offline replay duplicates the reminder.",
          "Replaying the queue created a second entry.",
        ][i],
        shadow: {
          status: "scored",
          value: i === 1 ? 8.9 : entry.value!,
          threshold: 8.8,
          recommend: true,
        },
      },
    ],
  }));
  return {
    ...summarize(cases),
    cases,
    filters: { cohort: "production", taskType: "Bug fix" },
  };
}
