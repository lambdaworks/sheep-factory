import { test } from "node:test";
import assert from "node:assert/strict";
import { completeYaml } from "../../mod/check.js";
import { readFileSync } from "node:fs";

const files = [
  "workers/lead/worker.md",
  "workers/builder/worker.md",
  "stages/implement.md",
  "skills/build/SKILL.md",
  "scorers/main/scorer.md",
];
const sources = {
  files,
  workers: [
    { name: "lead", role: "foreman" },
    { name: "builder", role: "implement" },
  ],
  models: [
    { id: "gpt-5", levels: ["low", "medium"] },
    { id: "example-lite", levels: ["low"] },
  ],
};
const stage = "blueprint:\n  stages:\n    build:\n      ";
const defaults = "workerDefaults:\n  harness:\n    ";
function query(input: string) {
  const cursor = input.indexOf("|");
  assert.notEqual(cursor, -1);
  return completeYaml(input.replace("|", ""), cursor, sources);
}
function labels(input: string) {
  return query(input)?.items.map((i) => i.label);
}
function apply(input: string) {
  const menu = query(input);
  assert.ok(menu?.items.length, input);
  const source = input.replace("|", "");
  return (
    source.slice(0, menu.start) + menu.items[0]!.insert + source.slice(menu.end)
  );
}

test("stage fields put missing requirements first and omit keys on both sides", () => {
  const menu = query(stage + "worker: lead\n      |\n      outputs: Patch")!;
  assert.deepEqual(
    menu.items.slice(0, 3).map((i) => [i.label, i.detail]),
    [
      ["prompt:", "Required"],
      ["to:", "Required"],
      ["gates:", "Optional"],
    ],
  );
  assert.ok(!menu.items.some((i) => ["worker:", "outputs:"].includes(i.label)));
  assert.equal(apply(stage + "pro|"), stage + "prompt: ");
  assert.equal(
    apply(stage + "pro|mpt: Explain # keep"),
    stage + "prompt: Explain # keep",
  );
  assert.deepEqual(labels(stage + "gates:\n        confirm:\n          |"), [
    "prompt:",
    "outputs:",
    "when:",
  ]);
});

test("worker references use draft definitions, respect the foreman and preserve quotes", () => {
  assert.deepEqual(labels("blueprint:\n  worker: |"), ["lead"]);
  assert.equal(apply(stage + "worker:|"), stage + "worker: builder");
  assert.deepEqual(labels(stage + "worker: |"), ["builder", "lead"]);
  assert.deepEqual(labels(stage + "worker: bux|"), []);
  const edited = "# 🐑\r\n" + stage + "worker: 'bu|ildr' # build\r\n";
  assert.equal(apply(edited), edited.replace("bu|ildr", "builder"));
  assert.equal(apply(stage + 'worker: "bu|'), stage + 'worker: "builder"');
});
test("a draft stage renamed below the cursor is offered in direct and conditional routes", () => {
  const sibling = "\n    inspect:\n      worker: lead";
  assert.deepEqual(labels(stage + "to: |" + sibling), [
    "build",
    "inspect",
    "end",
  ]);
  assert.equal(
    apply(stage + "to:\n        - stage: ins|" + sibling),
    stage + "to:\n        - stage: inspect" + sibling,
  );
  assert.deepEqual(
    labels("blueprint:\n  start: { to: | }\n  stages:\n    build: {}"),
    ["build"],
  );
});
test("prompt paths complete inside inline and block mappings without touching the rest of the file", () => {
  const src = readFileSync("examples/reminders/factory.yaml", "utf8");
  assert.equal(apply(src.replace("stages/implement.md", "st|")), src);
  assert.deepEqual(labels(stage + "prompt:\n        file: |"), [
    "stages/implement.md",
  ]);
  assert.equal(
    apply(stage + "prompt: { fi|: stages/implement.md }"),
    stage + "prompt: { file: stages/implement.md }",
  );
});
test("models and reasoning follow the local catalog", () => {
  assert.deepEqual(labels(defaults + "model: g|"), ["gpt-5"]);
  assert.deepEqual(
    labels(defaults + "model: example-lite\n    reasoningLevel: |"),
    ["low", "null"],
  );
  assert.deepEqual(labels(defaults + "reasoningLevel: |\n    model: gpt-5"), [
    "low",
    "medium",
    "null",
  ]);
});
test("no suggestions in comments, prose, literal blocks, or unrelated mappings", () => {
  for (const tail of [
    "# worker: bu|",
    "prompt: worker: bu|",
    "prompt: >\n        worker: bu|",
    "outputs: bu|",
    "gates:\n        worker: bu|",
    "description: test, worker: bu|",
  ])
    assert.equal(query(stage + tail), undefined, tail);
});

test("scoped source only suggests root keys owned by that section", () => {
  const root = (section: string) =>
    completeYaml("", 0, { ...sources, section })?.items.map((i) => i.label);
  assert.deepEqual(root("Workflow"), ["blueprint:"]);
  assert.ok(!root("Settings")?.includes("blueprint:"));
});

test("setup and scoped workflow insert the same key in an unfinished stage", () => {
  const full = readFileSync("examples/reminders/factory.yaml", "utf8");
  const draft = full.replace(
    "    implement:\n",
    "    consider:\n      worker: lead\n      pr|\n    implement:\n",
  );
  for (const text of [draft, draft.slice(draft.indexOf("blueprint:"))])
    assert.equal(apply(text), text.replace("pr|", "prompt: "));
});

test("automation completion is scoped to frontmatter, trigger fields and actual targets", () => {
  const query = (text: string) => {
    const source = "---\n" + text + "\n---\nReview";
    return completeYaml(source.replace("|", ""), source.indexOf("|"), {
      ...sources,
      section: "Automations",
      stages: ["review"],
    })?.items.map((i) => i.label);
  };
  assert.deepEqual(query("worker: b|"), ["builder"]);
  assert.deepEqual(query("stage: r|"), ["review"]);
  assert.deepEqual(query("triggers:\n  - provider: cu|"), ["custom"]);
  assert.deepEqual(query("triggers:\n  - provider: schedule\n    event: cr|"), [
    "cron_fired",
  ]);
  assert.ok(!query("stage: review\n|")?.includes("worker:"));
  assert.equal(query("enabled: true\n---\nworker: b|"), undefined);
});

test("model and reasoning suggestions follow the selected harness", () => {
  const claude = defaults + "type: claude-code\n    ";
  assert.ok(labels(claude + "model: |")?.includes("claude-sonnet-4-6"));
  assert.ok(!labels(claude + "model: |")?.includes("gpt-5"));
  assert.ok(labels(claude + "reasoningLevel: |")?.includes("max"));
  assert.ok(!labels(claude + "reasoningLevel: |")?.includes("minimal"));
});
