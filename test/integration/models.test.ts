import assert from "node:assert/strict";
import { test } from "node:test";
import { join } from "node:path";
import { seed } from "../../src/delivery/demo.ts";
import { panelCommand } from "../../src/panel/bridge.ts";
import { workspace } from "../support/checkout.ts";
import { fixturePlanner } from "../support/file-planner.ts";
import { localCore } from "../support/core.ts";

const { effectiveSettings, modelIssue, planIssues } = await import(
  new URL("../../mod/views/model-checks.js", import.meta.url).href
);
const catalog = {
  source: "bundled",
  models: [
    { id: "small", levels: ["low", "max"], api: false },
    { id: "large", levels: ["high", "low"], api: true },
  ],
};

test("model discovery uses the isolated configured CLI without login, a worker or a request receipt", (t) => {
  const { root, open } = workspace(t);
  const project = join(root, "checkout");
  seed(project);
  const store = open(project);
  const { core, terminals } = localCore();
  const lookup = () => panelCommand(store.root, core, "models").result;
  const previous = process.env.HERDR_FACTORY_CODEX;
  t.after(() => {
    if (previous === undefined) delete process.env.HERDR_FACTORY_CODEX;
    else process.env.HERDR_FACTORY_CODEX = previous;
  });
  process.env.HERDR_FACTORY_CODEX = fixturePlanner(project).planner;
  assert.deepEqual(lookup(), {
    source: "missing",
    projectId: store.projectId,
    models: [],
  });
  process.env.HERDR_FACTORY_CODEX = process.execPath;
  assert.equal(lookup().source, "unavailable");
  process.env.HERDR_FACTORY_CODEX = fixturePlanner(root).planner;
  const result = lookup();
  assert.equal(result.source, "bundled");
  assert.equal(result.projectId, store.projectId);
  assert.equal(result.models.length, 3);
  assert.deepEqual(result.models[1], {
    id: "gpt-5",
    levels: ["low", "medium"],
    api: true,
  });
  assert.doesNotMatch(JSON.stringify(result), /private catalog|fixture-codex/);
  assert.equal(terminals.size, 0);
  assert.equal(store.db.prepare("SELECT 1 FROM receipts").get(), undefined);
});

test("model checks follow live defaults, explicit overrides and Codex fallback", () => {
  const input = (value: string) => ({ value: () => value });
  const fields = {
    model: input("large"),
    reasoning: input("high"),
    "1.model": input(""),
    "1.reasoning": input("inherit"),
    "1.fallback": input("inherit"),
  };
  const check = () => modelIssue(catalog, effectiveSettings(fields, "1."));
  assert.equal(check(), undefined);
  fields["1.model"] = input("small");
  assert.match(check(), /high.*Choose low or Unset/);
  fields.reasoning = input("low");
  assert.equal(check(), undefined);
  fields["1.reasoning"] = input("off");
  fields.reasoning = input("high");
  assert.equal(check(), undefined);
  fields["1.model"] = input("");
  fields["1.fallback"] = input("codex");
  assert.match(check(), /runtime/);
});

test("review groups model warnings by stage and skips the local scorer", () => {
  const stage = { model: "small", reasoning: "low" };
  const plan = {
    stages: [stage, stage, { model: "custom", reasoning: "low" }],
    scorer: { model: "herdr-checks-v1" },
  };
  assert.deepEqual(planIssues(catalog, plan, false), [
    "Review · " + modelIssue(catalog, plan.stages[2]),
  ]);
  const warnings = planIssues(catalog, plan, true);
  assert.equal(warnings.length, 2);
  assert.match(warnings[0], /Scope, Build.*API key/);
  assert.match(warnings[1], /Review.*custom/);
  plan.scorer.model = "custom";
  assert.match(planIssues(catalog, plan, true)[1], /Review, Scorer/);
});
