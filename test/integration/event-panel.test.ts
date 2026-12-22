import { test } from "node:test";
import assert from "node:assert/strict";
import { panelElements } from "../support/panel-elements.ts";

test("Runs reviews exact event access, filters receipts and links retries to the original run", async (t) => {
  const { labels, actions, element } = panelElements(t);
  const { eventList, eventPage } = await import(
    new URL("../../mod/views/event-deliveries.js", import.meta.url).href
  );
  const event = {
    id: "trigger",
    review: "review-1",
    enabled: false,
    spec: {
      label: "Deploy",
      automation: "deploy",
      generation: 1,
      revision: "revision",
      trigger: { event: "deployment.failed", filter: { team: "api" } },
      task: { task: "Check failures", acceptance: "Verified", seconds: 120 },
      taskType: "Automation",
    },
    recent: [
      {
        status: "duplicate",
        runId: "existing",
        deliveryId: "retry",
        detail: "Already received.",
        utc: "12:03",
        generation: 1,
      },
      {
        status: "rejected",
        deliveryId: "prior",
        detail: "Paused.",
        utc: "12:01",
        generation: 1,
      },
    ],
  };
  const state = {
    data: { root: "/tmp/checkout", eventRows: [event] },
    online: true,
    eventPage: null as { id: string; review?: string; filter?: string } | null,
  };
  let request, run;
  const v = {
    state,
    submit(_: unknown, r: unknown) {
      request = r;
    },
    navigate(_: unknown, page: string, id: string) {
      run = [page, id];
    },
  };
  function render() {
    actions.clear();
    labels.length = 0;
    eventPage(v, element("body"));
  }
  eventList(v, element("body"));
  actions.get("access-trigger")!();
  render();
  assert.ok(labels.includes("Check failures"));
  assert.ok(labels.includes("Custom event"));
  Object.assign(event.spec, { sources: ["github"] });
  render();
  assert.ok(labels.includes("GitHub event") && labels.includes("github"));
  actions.get("authorize-event")!();
  assert.deepEqual(request, {
    command: "eventAccess",
    operation: "authorize",
    key: "trigger",
    review: "review-1",
  });
  event.review = "review-2";
  render();
  assert.ok(!actions.has("authorize-event"));
  event.enabled = true;
  state.eventPage = { id: "trigger" };
  render();
  assert.ok(labels.includes("Duplicate") && labels.includes("Rejected"));
  actions.get("event-run-0")!();
  assert.deepEqual(run, ["Runs", "existing"]);
  state.eventPage.filter = "rejected";
  render();
  assert.ok(!labels.includes("Duplicate") && labels.includes("Rejected"));
  actions.get("pause-event")!();
  assert.deepEqual(request, {
    command: "eventAccess",
    operation: "pause",
    key: "trigger",
    review: "review-2",
  });
});
