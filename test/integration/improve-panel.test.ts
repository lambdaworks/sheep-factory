import { test } from "node:test";
import assert from "node:assert/strict";
import { panelElements } from "../support/panel-elements.ts";
import { improveQuality, panelData } from "../support/panel-data.ts";

test("Improve scopes evidence, previews a draft, gates replay actions and binds undo to the displayed activation", async (t) => {
  const { actions, element, labels } = panelElements(t);
  const load = (name: string) =>
    import(new URL("../../mod/views/" + name + ".js", import.meta.url).href);
  const { improveView, investigationFooter } = await load("improve");
  const { qualityView, qualitySelection } = await load("quality");
  const { changeFooter } = await load("change-detail");
  const { changeActions } = await load("change-model");
  const data = panelData(),
    quality = improveQuality();
  Object.assign(data, { quality });
  Object.assign(data.improve.monitor, { target: 9.1 });
  const requests: unknown[] = [];
  const state = {
    page: "Improve",
    data,
    online: true,
    metric: null,
    investigation: null,
    proposal: null,
    comparison: null,
    benchmark: null,
    rejecting: null,
  };
  const view = {
    state,
    workspaceWidth: 632,
    submit: (_: unknown, r: unknown) => requests.push(r),
    factoryAction: (_: unknown, mode: string, r: unknown) =>
      requests.push([mode, r]),
    navigate: (_: unknown, page: string, id: string) =>
      requests.push([page, id]),
    rejection: { value: () => " " },
  };
  function render() {
    actions.clear();
    labels.length = 0;
    const body = element("body");
    if (state.page === "Quality") qualityView(view, body);
    else {
      improveView(view, body);
      if (state.investigation) investigationFooter(view);
      else changeFooter(view);
    }
    return labels.join(" ");
  }
  render();
  actions.get("investigate-test")!();
  assert.match(render(), /shadowThreshold: 8.8.*shadowThreshold: 9.1/s);
  assert.deepEqual(requests, []);
  actions.get("protocol-test")!();
  assert.deepEqual(requests.pop(), {
    command: "draft",
    pattern: "test",
    protocol: data.improve.illustration,
  });
  state.online = false;
  render();
  actions.get("explore-test")!();
  assert.deepEqual(requests, []);
  state.online = true;
  Object.assign(data.improve.patterns[0]!, { suppressed: true });
  render();
  assert.ok(!actions.has("protocol-test"));
  Object.assign(state, { page: "Quality", investigation: null });
  render();
  actions.get("quality-details")!();
  render();
  assert.ok(actions.has("cases-firstPass-all"));
  actions.get("cases-falsePositives")!();
  render();
  assert.deepEqual([...actions.keys()], ["evidence-case-1", "evidence-case-2"]);
  actions.get("evidence-case-2")!();
  assert.deepEqual(requests.pop(), ["Quality", "case-2"]);
  assert.equal(qualitySelection(quality, "falsePositives-all").cases.length, 9);
  assert.equal(qualitySelection(quality, "agreement").cases.length, 7);
  Object.assign(state, {
    page: "Improve",
    metric: null,
    proposal: "draft",
    comparison: "report",
  });
  Object.assign(data.improve.proposals[0]!, { approval: null });
  render();
  assert.ok(actions.has("compare") && !actions.has("approve-change"));
  state.rejecting = changeActions(state).key;
  render();
  assert.ok(!actions.has("compare") && actions.has("cancel-rejection"));
  Object.assign(state, {
    proposal: null,
    rejecting: null,
    benchmark: "finished",
    comparison: "result",
  });
  render();
  assert.ok(actions.has("approve-change"));
  const decision = {
    ...data.improve.history[0],
    generation: 2,
    revision: data.activeRevision,
    digest: "approved",
  };
  Object.assign(data, { generation: 2 });
  Object.assign(data.improve.benchmarks[0]!, { decision });
  Object.assign(data.improve.undo, { activation: "approved", command: "undo" });
  render();
  assert.ok(!actions.has("approve-change"));
  actions.get("undo-activation")!();
  assert.deepEqual(requests.pop(), ["decision", data.improve.undo]);
  Object.assign(data.improve.undo, { activation: "other" });
  render();
  assert.ok(!actions.has("undo-activation"));

  const harness = { type: "codex", model: "gpt-5", reasoningLevel: "medium" };
  const pair = [
    { name: "Current", harness },
    { name: "Smaller", harness: { ...harness, model: "gpt-5-mini" } },
  ] as const;
  Object.assign(data.improve, {
    configurations: [
      {
        suite: "models",
        name: "Models",
        revision: "a".repeat(64),
        worker: "builder",
        configurations: pair,
        tasks: 2,
        repetitions: 2,
        expectedTrials: 8,
        maxTrials: 4,
        timeoutMs: 1000,
        costCeilingUsd: 0,
        expectedCostUsd: 0,
      },
    ],
  });
  Object.assign(state, { page: "Experiments", benchmark: null });
  const planned = render();
  assert.match(
    planned,
    /BASELINE Current gpt-5 Medium reasoning CANDIDATE Smaller gpt-5-mini/,
  );
  assert.match(
    planned,
    /Expected trials 8 .*Trial limit 4 trials {2}· {2}1 second each.*\$0\.00 ceiling/s,
  );
  assert.match(planned, /stops this comparison early/);
  assert.match(planned, /benchmark compare models-aaaaaaaa models/);
  assert.doesNotMatch(planned, /Live comparisons/);
  Object.assign(data.improve, {
    live: [
      {
        id: "measured",
        state: "inspection",
        suite: "models",
        configurations: pair,
        trials: 2,
        expectedTrials: 8,
        maxTrials: 8,
        tokens: { used: 2200, ceiling: 20000, unknown: 1 },
        inspect: { reason: "This request may have reached the model." },
        report: { wins: 1, losses: 0, ties: 0 },
      },
    ],
  });
  const live = render();
  assert.match(live, /Live comparisons Live {2}· {2}Real model requests/);
  assert.match(live, /cannot be approved here/);
  assert.match(live, /Needs inspection/);
  assert.match(live, /2,200 of 20,000 {2}· {2}Usage unknown for 1 trial/);
  assert.match(live, /may have reached the model/);
  assert.ok(!actions.has("approve-change"));

  const [finished] = data.improve.benchmarks;
  const { patch: _, ...plan } = finished!.plan!;
  Object.assign(finished!, {
    decision: undefined,
    approval: null,
    plan: {
      ...plan,
      worker: "builder",
      configurations: { baseline: pair[0], candidate: pair[1] },
    },
    provenance: pair.map((configuration) => ({
      worker: "builder",
      configuration,
      scorer: { name: "node-test-tap-v1" },
    })),
  });
  Object.assign(state, {
    page: "Experiments",
    benchmark: "finished",
    comparison: "result",
  });
  const detail = render();
  assert.match(detail, /Builder on revision .*does not measure either model/);
  assert.match(detail, /Recorded · builder · Smaller · gpt-5-mini/);
  assert.match(detail, /Change the builder in Factory/);
  assert.ok(!actions.has("approve-change") && actions.has("reject-change"));

  Object.assign(quality, {
    scorers: [
      {
        name: "Patch checks",
        kind: "stage",
        results: [{ stage: "Build" }, { stage: "Build" }],
        scored: 1,
        passed: 1,
      },
    ],
  });
  Object.assign(state, {
    page: "Quality",
    benchmark: null,
    comparison: null,
    metric: null,
    qualityDetails: false,
  });
  assert.match(
    render(),
    /Patch checks Stage {2}· {2}Build 1 of 1 passed 1 without a score/,
  );
});
