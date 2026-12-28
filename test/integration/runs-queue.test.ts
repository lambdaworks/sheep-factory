import { test } from "node:test";
import assert from "node:assert/strict";
import { panelElements } from "../support/panel-elements.ts";
import { panelData } from "../support/panel-data.ts";

test("Runs lists queued runs in order with their place in line and a cancel action", async (t) => {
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
  const data = panelData();
  const base = data.runs[0]!;
  const rows = [
    { runId: "later", state: "queued", queuePosition: 2, version: 1 },
    { runId: "working", state: "running" },
    { runId: "soon", state: "queued", queuePosition: 1, version: 1 },
  ];
  Object.assign(data, {
    runs: rows.map((row) => ({ ...base, ...row })),
    parallel: {
      project: { limit: 2, used: 2, unlimited: false },
      machine: { limit: 4, used: 2, unlimited: false },
    },
  });
  const sent: unknown[] = [];
  const pages: string[] = [];
  const view = {
    state: { data, page: "Runs", online: true },
    rowFocus: new Map(),
    run: {},
    submit: (_: unknown, request: unknown) => sent.push(request),
    navigate: (_: unknown, page: string) => pages.push(page),
  };
  listing(view, element("body"), {});
  assert.ok(labels.includes("Queued  ·  2"));
  const soon = labels.findIndex((l) => l.startsWith("soon  "));
  const later = labels.findIndex((l) => l.startsWith("later  "));
  assert.ok(soon >= 0 && soon < later);
  assert.match(labels[soon]!, /1st in line$/);
  assert.match(labels[later]!, /2nd in line$/);
  assert.ok(
    labels.some((l) =>
      l.startsWith(
        "2 of 2 parallel runs are working. Queued runs start in order",
      ),
    ),
  );
  actions.get("cancel-soon")!();
  assert.deepEqual(sent, [
    { command: "cancel", runId: "soon", expectedVersion: 1 },
  ]);
  actions.get("parallel-runs")!();
  assert.deepEqual(pages, ["Machines"]);
  labels.length = 0;
  actions.clear();
  const queued = {
    ...data.detail,
    runId: "soon",
    state: "queued",
    version: 1,
    candidate: undefined,
    events: [{ occurred: "2026-12-28T14:06:00.000Z" }],
  };
  Object.assign(view, { run: runView(queued) });
  detail(view, element("body"), queued);
  runActions(view, queued);
  assert.ok(labels.some((l) => /Queued 14:06 UTC  ·  Factory /.test(l)));
  assert.ok(labels.includes("Not started"));
  assert.ok(!labels.includes("Running"));
  assert.ok(
    labels.some((l) =>
      l.startsWith(
        "2 of 2 parallel runs are working. This run starts on its own when one stops working.",
      ),
    ),
  );
  assert.ok(labels.some((l) => l.startsWith("Waiting ")));
  actions.get("cancel")!();
  assert.deepEqual(sent.pop(), {
    command: "cancel",
    runId: "soon",
    expectedVersion: 1,
  });
});
