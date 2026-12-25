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
  assert.ok(labels.includes("Choose another machine to start."));
  actions.get("automatic-placement")!();
  assert.equal(view.draft.runner, null);
  labels.length = 0;
  intake(view, element("body"));
  intakeActions(view);
  assert.ok(labels.includes("Queued when started · beta"));
  assert.ok(!labels.includes("Choose another machine to start."));

  const input = (value: string) => ({ value: () => value });
  const opened: string[] = [];
  const form = {
    workspaceWidth: 800,
    factoryAction: (_: object, action: string, revision: string) =>
      opened.push(action + " " + revision),
    showYaml: () => opened.push("yaml"),
    navigate: (_: object, page: string, id: string) =>
      opened.push(page + " " + id),
    draft: {
      adapter: "codex",
      runner: undefined,
      task: input("Post"),
      acceptance: input("One file"),
      type: input("Content"),
      seconds: input("300"),
      bugId: input(""),
      showFiles: false,
      draftFactory: true,
    },
    state: { online: true, data: {} },
  };
  const hook = {
    worker: "foreman",
    hookPath: "rules",
    reason: "This workflow uses a hook that Sheep Factory can’t run.",
  };
  const show = (extra: object) => {
    form.state.data = {
      activeRevision: "factory",
      base: "base",
      graph: {
        revision: "factory",
        ready: true,
        stages: [],
        settings: { maxAttempts: 3, checks: [] },
        entryOptions: { workers: [], stages: [] },
      },
      runs: [],
      codex: true,
      remoteRunners: [],
      dirty: true,
      dirtyCount: 40,
      dirtyFiles: ["AGENTS.md"],
      ...extra,
    };
    labels.length = 0;
    intake(form, element("body"));
    intakeActions(form);
    return [...labels];
  };
  const blocked = { compatibility: [hook] };
  const graph = {
    revision: "factory",
    ready: true,
    stages: [],
    settings: { maxAttempts: 3, checks: [] },
    ...blocked,
  };
  const review = {
    status: "review",
    revision: "next",
    commit: "abc",
    changes: ["checks", "webhooks", "write permissions and hooks"],
  };
  const edits = { uncommitted: ["factory.yaml"], activeCommitted: true };

  const waiting = show({ committed: review, graph, repository: edits });
  assert.ok(
    waiting.some((l) =>
      l.includes("workflow’s checks, webhooks and write permissions"),
    ),
  );
  assert.ok(waiting.includes("Review the last commit to start."));
  assert.ok(!waiting.includes(hook.reason));
  assert.ok(!waiting.includes("My edits"));
  assert.ok(!waiting.some((l) => l.includes("uncommitted")));
  assert.equal(form.draft.draftFactory, false);
  actions.get("review-commit")!();

  const unsupported = show({ graph });
  assert.ok(unsupported.includes(hook.reason));
  assert.ok(unsupported.includes("Fix the workflow’s hook to start."));
  actions.get("open-workflow-file")!();

  const busy = show({ runs: [{ runId: "r1", state: "running" }] });
  assert.ok(busy.includes("Finish the current run to start."));
  actions.get("busy-run")!();
  assert.deepEqual(opened, ["revision next", "yaml", "Runs r1"]);

  const ready = show({ repository: { ...edits, uncommitted: [] } });
  assert.ok(ready.includes("40 uncommitted changes won’t be included."));
  assert.ok(!ready.includes("My edits"));
  assert.ok(!ready.includes("Foreman · Default"));
  assert.ok(!ready.includes("AGENTS.md"));
  actions.get("dirty-files")!();
  assert.ok(show({}).includes("AGENTS.md"));

  const choice = show({ repository: edits });
  assert.ok(choice.includes("Last commit"));
  assert.ok(choice.includes("factory.yaml has changes you haven’t committed."));
  assert.ok(
    show({ repository: { ...edits, activeCommitted: false } }).includes(
      "Active",
    ),
  );
  Object.assign(form.draft, { advanced: true });
  assert.ok(show({}).includes("Foreman · Default"));
});
