import { test } from "node:test";
import assert from "node:assert/strict";
import { panelElements } from "../support/panel-elements.ts";
import { panelData } from "../support/panel-data.ts";

test("Work distinguishes owner review from live work and keeps feedback while reading evidence", async (t) => {
  const { labels, actions, element } = panelElements(t);
  const { listing } = await import(
    new URL("../../mod/views/inbox.js", import.meta.url).href
  );
  const { detail, runActions } = await import(
    new URL("../../mod/views/delivery.js", import.meta.url).href
  );
  const { runView } = await import(
    new URL("../../mod/views/run-model.js", import.meta.url).href
  );
  const { overview } = await import(
    new URL("../../mod/model.js", import.meta.url).href
  );
  const data = panelData();
  const r = data.detail;
  const path = "marketing/social-media/posts/15.happy-new-year.md";
  r.candidate.diff = r.candidate.diff.replaceAll("save.js", path);
  const view = {
    state: { data, page: "Work", online: true },
    rowFocus: new Map(),
    run: runView(r),
    reason: { value: () => "Keep this feedback", focus() {} },
    reasonKind: "defect",
  };
  const list = () => {
    labels.length = 0;
    listing(view, element("body"), overview(data));
    return labels.join(" ");
  };
  assert.match(list(), /Patch ready.*Attempt 1/);
  Object.assign(data.runs[0]!, { fileCount: 2 });
  assert.match(list(), /Patch ready.*2 files changed/);
  Object.assign(data.runs[0]!, { state: "running", stage: "build" });
  assert.match(list(), /In progress.*View live/);
  const render = () => {
    labels.length = 0;
    actions.clear();
    detail(view, element("body"), r);
    runActions(view, r);
  };
  Object.assign(r, {
    check: { exit: 1, log: "retry failed" },
    canAccept: false,
  });
  render();
  assert.ok(labels.includes(path));
  assert.ok(
    labels.includes("Tests failed. Request rework or discard the patch."),
  );
  actions.get("show-failed-check")!();
  render();
  assert.ok(labels.includes("Candidate tests") && labels.includes("Failed"));
  view.run.action = "rework";
  render();
  assert.ok(actions.has("confirm-rework"));
  actions.get("run-tab-patch")!();
  render();
  assert.ok(!actions.has("accept") && !actions.has("confirm-rework"));
  actions.get("return-to-form")!();
  render();
  assert.ok(
    actions.has("confirm-rework") && labels.includes("What needs to change?"),
  );
  const build = { stage: "build", worker: "builder", attempt: 2 };
  const judged = { status: "scored", model: "judge", rationale: "Why" };
  Object.assign(r, {
    quality: {
      gates: [],
      corrections: [],
      evidence: [],
      scores: [
        { ...judged, name: "Delivery", label: "clean", passed: true },
        {
          ...judged,
          name: "Depth",
          label: "shallow",
          passed: false,
          result: { kind: "worker", ...build },
        },
        {
          name: "Never",
          model: "judge",
          status: "unsampled",
          rubric: "Rubric",
          result: { kind: "stage", ...build },
        },
      ],
    },
  });
  view.run = runView(r);
  view.run.tab = "history";
  render();
  const scores = labels.join(" ");
  assert.match(scores, /Clean Task Delivery {2}· {2}judge Why/);
  assert.match(scores, /Shallow builder in Build {2}· {2}Attempt 2 Depth/);
  assert.match(scores, /Unsampled Build {2}· {2}Attempt 2 Never.*Rubric/);
  assert.match(scores, /Scores are advisory/);
  Object.assign(r, { quality: undefined });
  const question = {
    gateId: "question",
    stage: "plan",
    name: "Strategy",
    index: 0,
    total: 3,
    prompt: "Which approach?",
    outputs: "Investigate or Implement",
    revision: r.revision,
    evidenceDigest: "abc",
    attempt: 1,
  };
  Object.assign(r, {
    state: "await_gate",
    gate: undefined,
    candidate: undefined,
    pendingGate: question,
  });
  Object.assign(data.runs[0]!, {
    state: "await_gate",
    gateStage: "plan",
    question: "Strategy",
  });
  let submitted;
  Object.assign(view, {
    run: runView(r),
    submit: (_: unknown, request: unknown) => {
      submitted = request;
    },
  });
  assert.match(list(), /Answer question.*Strategy/);
  render();
  assert.ok(
    labels.includes(question.prompt) && labels.includes(question.outputs),
  );
  assert.ok(!labels.some((l) => l.includes("Evidence abc")));
  const brief = "**Angle** ![chart](https://example.com/a.png) !![b][c]";
  Object.assign(r, {
    gateEvidence: brief,
    visits: [
      {
        name: "plan",
        worker: "strategist",
        mode: "child",
        attempt: 1,
        at: "2026-12-25T12:00:00.000Z",
      },
    ],
  });
  for (const narrow of [false, true]) {
    Object.assign(view, { narrow });
    render();
    const at = (value: string) => labels.indexOf(value);
    const shown = "**Angle** [chart](https://example.com/a.png) [b][c]";
    assert.ok(at(question.prompt) < at("Plan from strategist"));
    assert.ok(at("Plan from strategist") < at(shown));
    assert.ok(at(shown) < at("Your answer"));
    assert.equal(labels.filter((l) => l === "Your answer").length, 1);
  }
  Object.assign(view, { narrow: false });
  view.run.tab = "timeline";
  render();
  assert.ok(labels.some((l) => l.includes("Evidence abc")));
  view.run.tab = "gate";
  render();
  assert.ok(!actions.has("accept"));
  actions.get("answer-gate")!();
  assert.deepEqual(submitted, {
    command: "answer",
    runId: "fix",
    expectedVersion: r.version,
    gate: question,
    answer: "Keep this feedback",
  });
  Object.assign(question, { choices: ["Revise preview", "Draft"] });
  submitted = undefined;
  render();
  actions.get("answer-gate")?.();
  assert.equal(submitted, undefined);
  actions.get("gate-choice-1")!();
  actions.get("gate-choice-0")!();
  render();
  actions.get("answer-gate")!();
  assert.deepEqual(submitted, {
    command: "answer",
    runId: "fix",
    expectedVersion: r.version,
    gate: question,
    answer: "Revise preview",
    feedback: "Keep this feedback",
  });
  Object.assign(r, {
    pendingGate: undefined,
    state: "running",
    stage: "analysis",
    entry: { stage: "summarize", worker: "foreman", sourceRun: "accepted-run" },
  });
  view.run = runView(r);
  render();
  assert.ok(labels.includes("Read-only report from accepted-run"));
  assert.ok(!labels.includes("Prepare the patch."));
  Object.assign(r, { state: "reported", summary: "All checks passed." });
  view.run = runView(r);
  render();
  assert.ok(labels.includes("All checks passed.") && !actions.has("accept"));
  Object.assign(r, {
    entry: undefined,
    pendingGate: undefined,
    state: "running",
    stage: "build",
    reports: [
      {
        name: "brief",
        index: 1,
        beforeBuild: true,
        summary: "**Angle** ![chart](https://example.com/a.png)",
      },
    ],
  });
  view.run = runView(r);
  render();
  assert.ok(labels.includes("**Angle** [chart](https://example.com/a.png)"));
  assert.ok(labels.some((l) => l.endsWith("Brief")));
  for (const [state, tab] of [
    ["running", "progress"],
    ["inspection", "inspection"],
    ["accepted", "retained"],
  ]) {
    assert.equal(runView({ ...r, state }).tab, tab);
  }
});
