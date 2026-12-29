import assert from "node:assert/strict";
import { test } from "node:test";
import { spawnSync } from "node:child_process";
import { readFileSync, readdirSync } from "node:fs";
// The generated bundle is what Desktop loads, so test it rather than the source.
import {
  automationData,
  updateAutomation,
  blueprintOffset,
  checkFile,
} from "../../mod/check.js";

const example = "examples/reminders/";
const factory = readFileSync(example + "factory.yaml", "utf8");
const builder = readFileSync(example + "workers/builder/worker.md", "utf8");

test("mod/check.js matches its sources", () => {
  const run = spawnSync(
    process.execPath,
    ["scripts/build-mod-check.mjs", "--check"],
    { encoding: "utf8" },
  );
  assert.equal(run.status, 0, run.stderr);
});

test("the example factory, workers and scorer have no problems", () => {
  assert.deepEqual(checkFile("factory.yaml", factory), []);
  for (const name of readdirSync(example + "workers")) {
    const path = "workers/" + name + "/worker.md";
    assert.deepEqual(checkFile(path, readFileSync(example + path, "utf8")), []);
  }
  const scorer = "scorers/delivery/scorer.md";
  assert.deepEqual(
    checkFile(scorer, readFileSync(example + scorer, "utf8")),
    [],
  );
});

for (const [title, before, after, expected] of [
  [
    "a misspelled prompt key",
    "prompt: { file: stages/implement.md }",
    "prompt: { fil: stages/implement.md }",
    [
      [27, "/blueprint/stages/implement/prompt/file", 'Add "file".'],
      [
        27,
        "/blueprint/stages/implement/prompt/fil",
        'Remove "fil". This field is not allowed here.',
      ],
    ],
  ],
  [
    "only the closest form of an incomplete stage",
    "    implement:\n",
    "    consider:\n      worker: foreman\n    implement:\n",
    [
      [25, "/blueprint/stages/consider/prompt", 'Add "prompt".'],
      [25, "/blueprint/stages/consider/to", 'Add "to".'],
    ],
  ],
  [
    "a value of the wrong type",
    "to: implement",
    "to: 5",
    [[24, "/blueprint/stages/scope/to", "This value must be string or array."]],
  ],
  [
    "a misspelled harness key",
    "    type: codex",
    "    typ: codex",
    [
      [8, "/workerDefaults/harness/type", 'Add "type".'],
      [
        9,
        "/workerDefaults/harness/typ",
        'Remove "typ". This field is not allowed here.',
      ],
    ],
  ],
  [
    "invalid x-herdr controls",
    "maxAttempts: 3",
    "maxAttempts: 0\n  bogus: 1",
    [
      [14, "/x-herdr/maxAttempts", "Use a positive integer."],
      [15, "/x-herdr/bogus", 'Remove "bogus". This field is not allowed here.'],
    ],
  ],
  [
    "duplicate and unregistered checks",
    "checks: [node-test]",
    "checks: [node-test, node-test, shell]",
    [
      [
        15,
        "/x-herdr/checks",
        "Supply a list of distinct trusted check IDs, or an empty list for no automated checks.",
      ],
      [
        15,
        "/x-herdr/checks/2",
        "Select a registered check ID such as node-test.",
      ],
    ],
  ],
  [
    "an unsupported controls version",
    "  version: 1",
    "  version: 2",
    [[13, "/x-herdr/version", "Set version to 1."]],
  ],
  [
    "a duplicate key",
    "name: Reminder fixes",
    "name: a\nname: b",
    [[3, "/", "Map keys must be unique."]],
  ],
  [
    "broken syntax, reporting only the first error",
    "blueprint:",
    "blueprint: [\n",
    [[19, "/", "Implicit keys need to be on a single line."]],
  ],
] as const)
  test("factory.yaml reports " + title, () => {
    assert.ok(factory.includes(before));
    const issues = checkFile("factory.yaml", factory.replace(before, after));
    assert.deepEqual(
      issues.map((i) => [i.line, i.field, i.message]).sort(),
      expected.map((e) => [...e]).sort(),
    );
  });

test("frontmatter problems point at lines in the Markdown file", () => {
  assert.deepEqual(
    checkFile(
      "workers/builder/worker.md",
      builder.replace(
        "workerRole: implement",
        "workerRole: implement\nbogus: 1",
      ),
    ),
    [
      {
        line: 3,
        field: "/bogus",
        message: 'Remove "bogus". This field is not allowed here.',
      },
    ],
  );
  assert.equal(
    checkFile("workers/builder/worker.md", "Instructions only.")[0]?.message,
    "Start the file with YAML frontmatter between two --- lines.",
  );
  assert.equal(
    checkFile("workers/builder/worker.md", "---\nworkerRole: [\n---\nBody")[0]
      ?.line,
    3,
  );
});

test("files without a schema check only YAML syntax", () => {
  assert.deepEqual(checkFile("stages/implement.md", "{ not: yaml"), []);
  assert.deepEqual(
    checkFile("skills/retry/SKILL.md", "---\nname: x\n---\nBody"),
    [],
  );
  assert.equal(checkFile("benchmarks/a/suite.yaml", "a: [").length, 1);
});

test("windows line endings report the same lines", () => {
  const issues = checkFile(
    "factory.yaml",
    factory.replace("  version: 1", "  version: 2").replace(/\n/g, "\r\n"),
  );
  assert.deepEqual(issues, [
    { line: 13, field: "/x-herdr/version", message: "Set version to 1." },
  ]);
});

test("section editing splits only at a final top-level blueprint", () => {
  const index = blueprintOffset(factory);
  assert.equal(index, factory.indexOf("blueprint:"));
  assert.equal(blueprintOffset("name: test\nblueprint: {}\nother: true"), null);
  assert.equal(blueprintOffset("name: |\n  blueprint: x\n"), null);
  assert.equal(blueprintOffset("name: [\nblueprint: {}"), null);
});

test("Desktop checks each resource against the pinned upstream schemas", () => {
  for (const [file, valid, invalid] of [
    ["imports/ops.yml", "source: acme/components", "source: 42"],
    [
      "workers/@ops/Review code/worker.md",
      "---\nworkerRole: review\n---\nReview.",
      "---\nunknown: true\n---\nReview.",
    ],
    [
      "automations/daily/automation.md",
      "---\ntriggers: [{provider: git, event: push}]\n---\nReview.",
      "---\ntriggers: []\n---\nReview.",
    ],
    ["runners/mac.yaml", "platform: {os: macos}", "platform: {os: linux}"],
    ["webhooks/issues.yaml", "secretName: ALERT", "authMode: signature"],
    [
      "benchmarks/demo/suite.yaml",
      "name: Sample\nscopeMode: task",
      "name: Sample",
    ],
    [
      "benchmarks/demo/tasks/one.yaml",
      "title: One\nprompt: Act\nsuccessCriteria: Pass",
      "title: One",
    ],
  ] as const) {
    assert.deepEqual(checkFile(file, valid), [], file);
    assert.ok(checkFile(file, invalid).length, file);
  }
  assert.deepEqual(
    checkFile(
      "factory.yaml",
      factory.replace("workerDefaults:", "agentDefaults:"),
    ),
    [],
  );
});

test("automation errors point at the conflicting target and invalid schedule", () => {
  const path = "automations/task/automation.md";
  const source =
    "---\nworker: builder\nstage: review\ntriggers:\n  - provider: schedule\n    event: cron_fired\n    schedule: {}\n---\nReview.";
  assert.deepEqual(
    checkFile(path, source).map((i) => [i.field, i.line]),
    [
      ["/stage", 3],
      ["/triggers/0/schedule/cron", 7],
    ],
  );
});

test("Visual edits preserve unknown provider fields, filter types, extensions and Markdown", () => {
  const raw = [
    "---",
    "# Keep for the shared factory",
    "displayName: Triage",
    "enabled: true",
    "triggers:",
    "  - provider: internal",
    "    event: issue",
    "    filter: {number: 7, labels: [bug, mobile], archived: false}",
    "    x-tenant: team",
    "x-audit: 123",
    "---",
    "",
    "Review **changes**.  ",
    "Keep this line.",
    "",
  ].join("\r\n");
  const before = automationData(raw);
  assert.equal(updateAutomation(raw, { enabled: true }, before.prompt), raw);
  const edited = updateAutomation(raw, { enabled: false });
  assert.equal(edited, raw.replace("enabled: true", "enabled: false"));
  const result = updateAutomation(edited, {
    triggers: [
      ...before.meta.triggers,
      { provider: "custom", event: "deploy.failed" },
    ],
  });
  const after = automationData(result);
  assert.deepEqual(after.meta.triggers[0], before.meta.triggers[0]);
  assert.equal(after.meta["x-audit"], 123);
  assert.ok(
    result.endsWith("\r\n\r\nReview **changes**.  \r\nKeep this line.\r\n"),
  );
  assert.deepEqual(checkFile("automations/example/automation.md", result), []);
});
