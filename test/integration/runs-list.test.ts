import { test } from "node:test";
import assert from "node:assert/strict";
import { panelElements } from "../support/panel-elements.ts";
import { panelData } from "../support/panel-data.ts";

test("Runs explains each ended run and offers to run discarded work again", async (t) => {
  const { labels, actions, element } = panelElements(t);
  const { listing } = await import(
    new URL("../../mod/views/inbox.js", import.meta.url).href
  );
  const { runActions } = await import(
    new URL("../../mod/views/delivery.js", import.meta.url).href
  );
  const { runView } = await import(
    new URL("../../mod/views/run-model.js", import.meta.url).href
  );
  const data = panelData();
  const base = data.runs[0]!;
  const rows = [
    { runId: "broken", state: "failed", hasPatch: 0 },
    { runId: "blocked", state: "failed", hasPatch: 1 },
    { runId: "dropped", state: "discarded", hasPatch: 1 },
    { runId: "gone", state: "failed", dismissed: 1, worktreeKept: 0 },
    { runId: "edited", state: "canceled", dismissed: 1, worktreeKept: 1 },
  ];
  Object.assign(data, { runs: rows.map((row) => ({ ...base, ...row })) });
  const again: string[] = [];
  const view = {
    state: { data, page: "Runs", online: true },
    rowFocus: new Map(),
    run: {},
    showDismissed: true,
    runAgain: (_: unknown, run: { runId: string }) => again.push(run.runId),
  };
  listing(view, element("body"), {});
  const line = (id: string) => labels.find((l) => l.startsWith(id + "  "));
  assert.match(line("broken")!, /No patch recorded$/);
  assert.match(line("blocked")!, /Attempt 1$/);
  assert.doesNotMatch(line("dropped")!, /Attempt/);
  assert.match(line("gone")!, /Failed, worktree removed$/);
  assert.match(line("edited")!, /Canceled, worktree kept$/);
  assert.ok(!actions.has("again-broken"));
  actions.get("again-dropped")!();
  const discarded = { ...data.detail, state: "discarded" };
  Object.assign(view, { run: runView(discarded) });
  runActions(view, discarded);
  actions.get("run-again")!();
  assert.deepEqual(again, ["dropped", "fix"]);
});
