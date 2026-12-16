import { examples, illustration } from "../../src/improve/replay.ts";
import { summarize, type Case } from "../../src/quality/report.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  mkdtempSync,
  rmSync,
  readFileSync,
  writeFileSync,
  existsSync,
  realpathSync,
  mkdirSync,
} from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { execFileSync } from "node:child_process";
import { install } from "../../src/panel/install.ts";

test("Desktop checks the installed overlay and every eager panel state", (t) => {
  const home = realpathSync(mkdtempSync(join(tmpdir(), "hf-native-")));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const { dest } = install(home);
  const file = join(dest, "main.js");
  const source = readFileSync(file, "utf8");
  const cases: Case[] = [
    {
      runId: "fix",
      taskType: "Bug fix",
      started: "2026-12-16",
      revision: "b".repeat(64),
      cohort: "demo",
      evaluator: "checks-v1",
      state: "await_owner",
      attempts: 1,
      costs: [0],
      gates: [{ attempt: 1, gateId: "gate", digest: "candidate" }],
      corrections: [],
    },
  ];
  const sample = examples();
  const pattern = {
    patternId: "test",
    taskType: "Bug fix",
    reason: "duplicate saves",
    support: ["case-1"],
    falsePositives: ["case-1"],
    counterexamples: ["case-4"],
    missing: [],
    unscored: [],
    discovery: sample[0].decisions,
    affectedFraction: 1 / 9,
    population: 9,
  };
  const data = {
    improve: {
      activeRevision: "a".repeat(64),
      generation: 2,
      undo: { previous: "b".repeat(64) },
      history: [
        {
          kind: "approve",
          actor: "Owner",
          at: "now",
          previous: "base",
          revision: "next",
          generation: 2,
          proposal: "draft",
          comparison: "report",
          policy: { taskType: "Fix", evaluator: "checks-v1" },
          followup: {
            status: "regression",
            minimum: 2,
            before: { count: 2, accepted: 1, failedChecks: [] },
            after: { count: 2, accepted: 2, failedChecks: [] },
            alerts: [
              {
                reason: "Additional good changes held",
                cases: ["example"],
                limit: 0,
              },
            ],
          },
        },
      ],
      benchmarks: [
        {
          id: "finished",
          suite: "records",
          available: true,
          planDigest: "draft",
          digest: "result",
          approval: { comparison: "result" },
          plan: {
            generation: 2,
            baseline: "base",
            candidate: "next",
            patch: { path: "SKILL.md", before: "Original", after: "New" },
            environment: { node: process.version },
            limits: {
              taskFamily: "Fix",
              repetitions: 2,
              timeoutMs: 100,
              costCeilingUsd: 0,
              protocol: { minPairs: 2, minGain: 0.5, maxLosses: 0 },
            },
            tasks: [
              { id: "retry", prompt: "Fix retry", commit: "a".repeat(40) },
            ],
          },
          report: {
            state: "complete",
            verdict: "eligible",
            pairs: 2,
            wins: 2,
            losses: 0,
            ties: 0,
            mixed: 0,
            incomplete: 0,
            costUsd: 0,
            baselineRate: 0,
            candidateRate: 1,
            tasks: [{ id: "retry", result: "win" }],
          },
        },
        {
          id: "record-policy",
          suite: "records",
          report: {
            verdict: "running",
            state: "running",
            pairs: 1,
            wins: 1,
            losses: 0,
            ties: 0,
            mixed: 0,
            incomplete: 1,
            costUsd: 0,
            baselineRate: 0,
            candidateRate: 1,
            tasks: [
              { id: "retry", result: "win" },
              { id: "contacts", result: "incomplete" },
            ],
          },
        },
      ],
      patterns: [pattern],
      examples: sample,
      illustration,
      proposals: [
        {
          available: true,
          approval: { comparison: "report" },
          draft: {
            ...pattern,
            digest: "draft",
            revision: "rev",
            candidate: "next",
            title: "Raise threshold",
            diagnosis: "Duplicate saves",
            costRisk: "Extra holds",
            expectedEffect: "Fewer recommendations",
            patch: "- 8.8\n+ 9.1",
            protocol: illustration,
          },
          comparisons: [
            { ...sample[1], digest: "report", at: "now", excluded: [] },
          ],
        },
      ],
    },
    quality: { ...summarize(cases), cases, filters: { cohort: "demo" } },
    machine: "Local Mac",
    root: "/tmp/project",
    base: "a".repeat(40),
    activeRevision: "b".repeat(64),
    revisions: [{ digest: "b".repeat(64) }],
    graph: {
      name: "Reminder fixes",
      revision: "b".repeat(64),
      ready: true,
      settings: {
        maxAttempts: 3,
        checks: [{ id: "node-test", argv: ["node", "--test"] }],
      },
      stages: [
        {
          name: "build",
          role: "builder",
          worker: "builder",
          prompt: "Fix",
          skills: { retry: "skills/retry/SKILL.md" },
        },
      ],
      sources: ["src/" + "verylong".repeat(25) + ".ts"],
    },
    refreshed: new Date().toISOString(),
    runs: [
      {
        runId: "fix",
        state: "await_owner",
        revision: "b".repeat(64),
        updated: new Date().toISOString(),
        started: new Date().toISOString(),
        title: "Retry saves",
        attempt: 1,
        stage: "review",
      },
    ],
    detail: {
      runId: "fix",
      state: "await_owner",
      stage: "review",
      attempt: 1,
      limit: 3,
      task: { task: "Fix retry", acceptance: "One save" },
      candidate: { digest: "c".repeat(64) },
      gate: { evidenceDigest: "d".repeat(64) },
      review: { summary: "Reviewed", findings: [] },
      regression: { exit: 1 },
      check: { exit: 0 },
      events: [
        {
          version: 1,
          event: "launched",
          occurred: new Date().toISOString(),
          terminal: "t123",
        },
      ],
    },
  };
  for (const page of [
    "Project",
    "Projects",
    "Setup",
    "Starter",
    "Demo",
    "Saved",
    "Inbox",
    "Blueprint",
    "Quality",
    "Improve",
    "Investigation",
    "New run",
    "Detail",
  ]) {
    const fixture = `if(checking()){
   this.narrow=true;Object.assign(this.state,{location:{cwd:"/tmp"},data:${JSON.stringify(data)},page:"${page}",online:true,confirmed:${page !== "Project"},selected:${page === "Detail" ? '"fix"' : "null"}});
   if(this.state.page==="Projects")this.state.data.directory={used:0,limit:2,projects:[{projectId:"project",root:"/demo",counts:1,runs:1,attention:0,available:true}],schedules:[{id:"daily",enabled:false,spec:{adapter:"demo",time:"09:00",zone:"UTC",task:{task:"Fix reminders",seconds:30,files:["reminders.mjs"]}},next:[],recent:[]}],destinations:[{name:"test",snapshot:{machine:"example",at:"now",runs:[]}}]};
   if(this.state.page==="Improve")Object.assign(this.state,{examples:true,benchmark:"finished"});
   if(["Setup","Starter","Demo","Saved"].includes(this.state.page)){
     const mode=this.state.page;
     this.state.page="Improve";
     Object.assign(this.state.data,{activeRevision:null,revisions:mode==="Saved"?[{digest:"saved"}]:[],runs:[]});
     this.state.data.improve.benchmarks=[];
     this.state.data.improve.issue="Unbound";
     if(mode==="Starter"){
       this.state.setup="create";
       this.starter=Object.fromEntries(["name","model","attempts","threshold"].map(key=>[key,InputState.new({value:key})]));
     }
     if(mode==="Demo")Object.assign(this.state,{setup:"demo",scenario:1});
   }
   if(this.state.page==="Investigation")Object.assign(this.state,{page:"Improve",proposal:"draft",discovery:"draft"});
   this.prepareRows(cx);this.newDraft("codex");return;
 }`;
    const js = source.replace(/if\s*\(checking\(\)\)\s*return;/, () => fixture);
    assert.notEqual(js, source);
    writeFileSync(file, js);
    execFileSync("herdr-app", ["check", dest], {
      env: { ...process.env, HERDR_APP_HOME: home },
      timeout: 60000,
      killSignal: "SIGKILL",
    });
  }
  const updated = install(home);
  assert.equal(readFileSync(file, "utf8"), source);
  assert.ok(updated.previous && existsSync(updated.previous));
  assert.ok(install(home, true).removed);
  assert.ok(!existsSync(dest));
  assert.ok(!install(home, true).removed);
  mkdirSync(dest);
  assert.throws(() => install(home), /unmanaged/);
  assert.throws(() => install(home, true), /unmanaged/);
});
