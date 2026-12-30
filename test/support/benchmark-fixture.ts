import { cpSync, mkdirSync, writeFileSync, appendFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { stringify } from "yaml";
import { seed } from "../../src/delivery/demo.ts";
import { git } from "../../src/delivery/git.ts";

const builder = `export default function build({instructions,files}) {
  const edits = [];
  if (instructions.includes("Keep the first record for each stable ID.")) {
    for (const [path,content] of Object.entries(files)) {
      const code = content.replace("  rows.push(request);",
        "  const first = rows.find(item => item.id === request.id);\\n  if (first) return first;\\n  rows.push(request);");
      edits.push({path,content:code,executable:false});
    }
  }
  return {edits,summary:"Apply the configured record policy."};
}
`;
const common = `import test from "node:test";
import assert from "node:assert/strict";
`;

export function benchmarkDemo(directory: string) {
  const root = resolve(directory);
  seed(root);
  writeFileSync(
    join(root, "contacts.mjs"),
    "export function add(rows, request) {\n  rows.push(request);\n  return rows.at(-1);\n}\n",
  );
  git(root, "add", "contacts.mjs");
  git(root, "commit", "-qm", "Add contact import fixture");
  const commit = git(root, "rev-parse", "HEAD");
  const baseline = join(root, "baseline"),
    candidate = join(root, "candidate");
  cpSync(new URL("../../examples/reminders/", import.meta.url), baseline, {
    recursive: true,
  });
  const dir = join(baseline, "benchmarks", "records");
  mkdirSync(join(dir, "tasks"), { recursive: true });
  writeFileSync(join(dir, "builder.mjs"), builder);
  writeFileSync(
    join(dir, "suite.yaml"),
    stringify({
      name: "Stable record identity",
      worker: "builder",
      tasks: ["retry", "contacts"],
      "x-herdr": {
        version: 1,
        taskFamily: "record identity",
        discovery: [
          {
            id: "invoice",
            bugId: "billing-1",
            prompt: "An invoice webhook was processed twice.",
          },
        ],
        repetitions: 2,
        maxTrials: 8,
        costCeilingUsd: 0,
        timeoutMs: 10000,
        protocol: {
          metric: "acceptance",
          minPairs: 2,
          minGain: 0.5,
          maxLosses: 0,
          maxCheckRegressions: 0,
        },
      },
    }),
  );
  for (const [id, path, fn, title, prompt] of [
    [
      "retry",
      "reminders.mjs",
      "save",
      "Lost response",
      "Avoid saving a reminder twice after a lost response.",
    ],
    [
      "contacts",
      "contacts.mjs",
      "add",
      "Contact import",
      "Keep the original contact when importing an overlapping address book.",
    ],
  ] as const) {
    const header =
      common + "import {" + fn + " as record} from './" + path + "';\n";
    writeFileSync(
      join(dir, "tasks", id + ".yaml"),
      stringify({
        title,
        prompt,
        successCriteria: "Keep one original entry per ID.",
        startingRepoRefs: ["github:example/reminders@" + commit],
        "x-herdr": {
          version: 1,
          bugId: id + "-1",
          files: [path],
          checks:
            header +
            `test("distinct records",()=>{
 const rows=[];
 record(rows,{id:1});
 record(rows,{id:2});
 assert.deepEqual(rows,[{id:1},{id:2}]);
});
`,
          acceptance:
            header +
            (id === "retry"
              ? `test("lost acknowledgement",()=>{
 const rows=[], first=record(rows,{id:42});
 assert.equal(record(rows,{id:42}),first);
 assert.equal(rows.length,1);
});
`
              : `test("overlapping import",()=>{
 const rows=[{id:"a",name:"Ada"},{id:"b",name:"Ben"}];
 record(rows,{id:"a",name:"Alice"});
 assert.deepEqual(rows,[{id:"a",name:"Ada"},{id:"b",name:"Ben"}]);
});
`),
        },
      }),
    );
  }
  cpSync(baseline, candidate, { recursive: true });
  appendFileSync(
    join(candidate, "workers/builder/skills/retry/SKILL.md"),
    "\nKeep the first record for each stable ID.\n",
  );
  return { root, commit, baseline, candidate, suite: "records" };
}
