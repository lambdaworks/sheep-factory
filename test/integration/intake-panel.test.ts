import assert from "node:assert/strict";
import { test } from "node:test";
import { panelElements } from "../support/panel-elements.ts";

test("rendering an unavailable remote choice keeps it until the user picks a target", async (t) => {
  const { labels, element, actions } = panelElements(t);
  const { intake, intakeActions } = await import(
    new URL("../../mod/views/intake.js", import.meta.url).href
  );
  const view = {
    draft: { runner: "removed" as string | null | undefined, adapter: "demo" },
    state: {
      menu: "execution-target",
      online: true,
      data: {
        activeRevision: "factory",
        graph: { revision: "factory", ready: true },
        runs: [],
        demo: { task: "Fix retries", acceptance: "One reminder", seconds: 30 },
        remoteRunners: [],
      },
    },
  };
  for (const target of ["removed", null]) {
    view.draft.runner = target;
    view.state.menu = "execution-target";
    labels.length = 0;
    intake(view, element("body"));
    intakeActions(view);
    assert.equal(view.draft.runner, target);
    assert.ok(labels.includes("Runner unavailable"), labels.join(" | "));
    assert.ok(
      labels.includes("Choose an available runner or This Mac."),
      labels.join(" | "),
    );
    actions.get("target-undefined")!();
    assert.equal(view.draft.runner, undefined);
  }
  const data = view.state.data;
  Object.assign(data, {
    base: "base",
    graph: {
      ...data.graph,
      execution: {},
      compatibility: [{ worker: "builder" }],
    },
    remoteRunners: ["alpha", "beta"].map((name, i) => ({
      name,
      snapshot: {
        base: "base",
        revision: "factory",
        capabilities: ["start"],
        runner: {
          policy: [i === 0 ? "Setup commands are disabled." : null],
          adapters: ["demo"],
          busy: true,
          used: 1,
          limit: 1,
        },
      },
    })),
  });
  view.draft.runner = "alpha";
  labels.length = 0;
  intake(view, element("body"));
  intakeActions(view);
  assert.equal(view.draft.runner, "alpha");
  assert.ok(labels.includes("Launch blocked"));
  actions.get("automatic-placement")!();
  assert.equal(view.draft.runner, null);
  labels.length = 0;
  intake(view, element("body"));
  intakeActions(view);
  assert.ok(labels.includes("Queued when started · beta"));
  assert.ok(!labels.includes("Launch blocked"));
});
