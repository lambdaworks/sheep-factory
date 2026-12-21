import assert from "node:assert/strict";
import { test } from "node:test";
import { panelElements } from "../support/panel-elements.ts";

test("stopping retries asks the owner to acknowledge an unresolved delivery", async (t) => {
  const { labels, element, actions } = panelElements(t);
  const { remoteRuns } = await import(
    new URL("../../mod/views/remote-runs.js", import.meta.url).href
  );
  const sent: unknown[] = [];
  const attempt = {
    requestId: "queued",
    runId: "example",
    assignment: { name: "studio" },
    state: "needs_inspection",
    canAbandon: true,
    abandoned: false,
  };
  const view = {
    state: { data: { remoteQueue: [attempt] } },
    submit: (_: unknown, request: unknown) => sent.push(request),
  };
  remoteRuns(view, element("body"));
  actions.get("stop-retries-queued")!();
  assert.deepEqual(sent, []);
  remoteRuns(view, element("body"));
  assert.ok(labels.includes("A delivery may still be running on studio."));
  actions.get("confirm-stop-retries-queued")!();
  assert.deepEqual(sent, [
    { command: "remoteAbandonQueued", queuedRequestId: "queued" },
  ]);
  attempt.abandoned = true;
  attempt.canAbandon = false;
  labels.length = 0;
  actions.clear();
  remoteRuns(view, element("body"));
  assert.ok(labels.some((label) => label.includes("Retries stopped")));
  assert.ok(!actions.has("stop-retries-queued"));
});
