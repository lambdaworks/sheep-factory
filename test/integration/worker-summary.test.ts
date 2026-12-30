import assert from "node:assert/strict";
import { test } from "node:test";
import { panelElements } from "../support/panel-elements.ts";

test("New run shows worker readiness, shared plans and sign-in help for the affected harness", async (t) => {
  const { labels, element, actions } = panelElements(t);
  const { intake, intakeActions, launchState } = await import(
    new URL("../../mod/views/intake.js", import.meta.url).href
  );
  const input = (value: string) => ({ value: () => value });
  const codex = {
    type: "codex",
    model: "gpt-6.3-astra",
    reasoningLevel: "high",
  };
  const workers = {
    foreman: codex,
    strategist: codex,
    writer: codex,
    editor: codex,
  };
  const claude = { status: "Sign-in required", auth: "" };
  const view = {
    narrow: false,
    workspaceWidth: 632,
    draft: {
      adapter: "codex",
      task: input("Draft a post"),
      acceptance: input("One file"),
      type: input("Content"),
      seconds: input("300"),
      bugId: input(""),
    },
    state: {
      online: true,
      harnessDialog: null as { type: string } | null,
      harnesses: {
        codex: { status: "Ready", auth: "chatgpt" },
        "claude-code": claude,
      },
      data: {
        activeRevision: "factory",
        graph: {
          revision: "factory",
          ready: true,
          workers,
          required: Object.keys(workers),
          stages: [],
          settings: { maxAttempts: 3, checks: [] },
        },
        runs: [],
        codex: true,
        remoteRunners: [],
      },
    },
  };
  function show() {
    labels.length = 0;
    actions.clear();
    intake(view, element("body"));
    intakeActions(view);
    return launchState(view);
  }
  assert.equal(show().blocked, false);
  assert.ok(labels.includes("Workers on This Mac"));
  assert.ok(labels.includes("Strategist"));
  assert.equal(labels.filter((l) => l === "Ready").length, 4);
  assert.equal(labels.filter((l) => l === codex.model).length, 4);
  assert.deepEqual(
    labels.filter((l) => l.includes("subscription")),
    ["ChatGPT subscription  ·  Plan limits apply."],
  );
  assert.ok(labels.some((l) => l.startsWith("OpenAI receives")));

  workers.writer = {
    ...codex,
    type: "claude-code",
    model: "claude-sonnet-4-6",
  };
  assert.equal(show().blocked, true);
  assert.ok(labels.includes("Sign-in required"));
  assert.ok(labels.includes("Sign in to Claude on This Mac to run Writer."));
  for (const id of ["manage-workers", "connect-worker"]) {
    actions.get(id)!();
    assert.deepEqual(view.state.harnessDialog, { type: "claude-code" });
    view.state.harnessDialog = null;
  }
  Object.assign(claude, { status: "Ready", auth: "subscription" });
  view.narrow = true;
  view.workspaceWidth = 388;
  assert.equal(show().blocked, false);
  assert.ok(!actions.has("connect-worker"));
  assert.ok(labels.includes("Claude Code  ·  claude-sonnet-4-6"));
  assert.ok(labels.includes("ChatGPT and Claude plans"));
  view.state.harnesses.codex.auth = "api-key";
  assert.equal(show().blocked, false);
  assert.ok(labels.includes("Ready · API key"));
  assert.ok(labels.includes("API calls may incur charges."));
});
