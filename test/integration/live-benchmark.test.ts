import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import { readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { parse, stringify } from "yaml";
import { workspace } from "../support/checkout.ts";
import { benchmarkDemo } from "../support/benchmark-fixture.ts";
import { showLive, listLive } from "../../src/benchmark/live.ts";
import { review } from "../../src/activation/service.ts";
import { active, importFactory } from "../../src/factory/revisions.ts";
import { resolveFactory } from "../../src/factory/resolve.ts";
import { digestOf } from "../../src/improve/replay.ts";
import { readUsage } from "../../src/delivery/codex-json.ts";

const cli = resolve("src/cli.ts");
const mac = { skip: process.platform !== "darwin" };
const literal = (value: string) => JSON.stringify(value).replaceAll("?", "\\?");

function setup(t: TestContext) {
  const { root: dir, open } = workspace(t);
  const demo = benchmarkDemo(join(dir, "repo"));
  const suite = join(demo.baseline, "benchmarks/records/suite.yaml");
  writeFileSync(
    suite,
    stringify({
      ...parse(readFileSync(suite, "utf8")),
      configurations: [
        { name: "Current" },
        {
          name: "Smaller",
          workers: [{ worker: "builder", model: "gpt-5-mini" }],
        },
      ],
    }),
  );
  const store = open(demo.root);
  importFactory(store, resolveFactory(demo.baseline), true);
  const answer = (path: string, fixed: boolean) => {
    const content = readFileSync(join(demo.root, path), "utf8");
    return literal(
      JSON.stringify({
        summary: "Keep the first record.",
        edits: [
          {
            path,
            executable: false,
            content: fixed
              ? content.replace(
                  "  rows.push(request);",
                  "  const first = rows.find(item => item.id === request.id);\n  if (first) return first;\n  rows.push(request);",
                )
              : content,
          },
        ],
      }),
    );
  };
  const source = `
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <unistd.h>
#ifndef VERSION
#define VERSION "codex-cli stand-in"
#endif
static char text[1048576];
int main(int argc,char **argv){
  if(!strcmp(argv[argc-1],"--version")){puts(VERSION);return 0;}
  if(argc<4||strcmp(argv[1],"exec"))return 2;
  if(!getenv("CODEX_API_KEY")||strcmp(getenv("CODEX_API_KEY"),"fixture"))return 3;
  int json=0,ephemeral=0,small=0;
  for(int i=1;i<argc;i++){
    if(!strcmp(argv[i],"--json"))json=1;
    if(!strcmp(argv[i],"--ephemeral"))ephemeral=1;
    if(!strcmp(argv[i],"gpt-5-mini"))small=1;
  }
  if(!json||!ephemeral)return 4;
  fread(text,1,sizeof(text)-1,stdin);
  const char *hidden[]={"distinct records","{id:42}","overlapping import","Keep one original entry"};
  for(int i=0;i<4;i++)if(strstr(text,hidden[i]))return 9;
#ifdef HANG
  sleep(4);
#endif
  int contacts=!!strstr(text,"\\"files\\":{\\"contacts.mjs\\"");
  FILE *out=fopen("answer.json","w");
  if(!out)return 5;
  fputs(contacts?(small?${answer("contacts.mjs", true)}:${answer("contacts.mjs", false)}):(small?${answer("reminders.mjs", true)}:${answer("reminders.mjs", false)}),out);
  fclose(out);
  puts("{\\"type\\":\\"turn.started\\"}");
#ifdef NO_USAGE
  puts("{\\"type\\":\\"turn.completed\\"}");
#else
  puts("{\\"type\\":\\"turn.completed\\",\\"usage\\":{\\"input_tokens\\":1000,\\"cached_input_tokens\\":200,\\"output_tokens\\":100}}");
#endif
  return 0;
}`;
  function standIn(name: string, ...flags: string[]) {
    const binary = join(dir, name);
    execFileSync("/usr/bin/cc", [...flags, "-x", "c", "-", "-o", binary], {
      input: source,
    });
    return binary;
  }
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    SHEEP_FACTORY_HOME: store.root,
    SHEEP_FACTORY_CODEX: standIn("codex"),
    CODEX_API_KEY: "fixture",
  };
  const cmd = (...args: string[]) =>
    JSON.parse(
      execFileSync(process.execPath, [cli, ...args], {
        cwd: demo.root,
        env,
        encoding: "utf8",
      }),
    );
  const live = (...args: (string | number)[]) =>
    cmd("benchmark", "live", ...args.map(String));
  function refused(...args: (string | number)[]) {
    const proc = spawnSync(
      process.execPath,
      [cli, "benchmark", "live", ...args.map(String)],
      { cwd: demo.root, env, encoding: "utf8" },
    );
    assert.notEqual(proc.status, 0, proc.stdout);
    return proc.stdout + proc.stderr;
  }
  function authorize(key: string, trials: number, tokens: number) {
    const { planDigest } = live("plan", "records", trials, tokens);
    return live("authorize", key, "records", trials, tokens, planDigest);
  }
  const count = (kind: string) =>
    store.db
      .prepare("SELECT count(*) AS n FROM live_events WHERE kind=?")
      .get(kind)?.n;
  return {
    ...demo,
    dir,
    store,
    env,
    cmd,
    live,
    refused,
    authorize,
    count,
    standIn,
  };
}

test("Codex usage is accepted only from one complete turn with whole token counts", () => {
  const line = (usage: unknown, type = "turn.completed") =>
    JSON.stringify({ type, usage });
  const good = { input_tokens: 10, cached_input_tokens: 4, output_tokens: 2 };
  assert.deepEqual(readUsage(line(good) + "\n"), {
    input: 10,
    cached: 4,
    output: 2,
  });
  for (const bad of [
    "",
    "text",
    line(undefined),
    line({ input_tokens: 10 }),
    line({ ...good, output_tokens: -1 }),
    line({ ...good, input_tokens: 1.5 }),
    line({ ...good, cached_input_tokens: 11 }),
    line({ input_tokens: 0, output_tokens: 0 }),
    line(good) + "\n" + line(good),
    line(good) + "\n" + line(undefined, "turn.failed"),
  ])
    assert.equal(readUsage(bad), null, bad);
});

test(
  "an authorized live comparison measures both models and stays apart from offline evidence",
  mac,
  (t) => {
    const p = setup(t);
    const prices = join(p.dir, "prices.json");
    const price = { input: 10, cached: 1, output: 100 };
    writeFileSync(
      prices,
      JSON.stringify({ "gpt-6.2-sol": price, "gpt-5-mini": price }),
    );
    const plan = p.live("plan", "records", 8, 20000, prices);
    assert.deepEqual(
      plan.configurations.map((c: any) => c.harness.model),
      ["gpt-6.2-sol", "gpt-5-mini"],
    );
    assert.equal(plan.expectedTrials, 8);
    assert.equal(plan.maxTokens, 20000);
    assert.equal(plan.estimatedCeilingUsd, 2);
    assert.match(plan.overrun, /can use more than the tokens that remain/);
    assert.equal(
      "estimatedCeilingUsd" in p.live("plan", "records", 8, 20000),
      false,
    );
    assert.equal(p.count("plan"), 0);

    assert.match(p.refused("run", "models"), /Unknown live comparison/);
    const args = ["authorize", "models", "records"];
    for (const changed of [
      [7, 20000, plan.planDigest, prices],
      [8, 20001, plan.planDigest, prices],
      [8, 20000, plan.planDigest],
    ])
      assert.match(p.refused(...args, ...changed), /plan changed/);
    p.env.SHEEP_FACTORY_WORKER = "1";
    assert.match(
      p.refused(...args, 8, 20000, plan.planDigest, prices),
      /Workers cannot issue owner commands/,
    );
    delete p.env.SHEEP_FACTORY_WORKER;
    const saved = p.live(...args, 8, 20000, plan.planDigest, prices);
    assert.equal(saved.state, "authorized");
    assert.equal(p.count("claim"), 0);

    const codex = p.env.SHEEP_FACTORY_CODEX;
    p.env.SHEEP_FACTORY_CODEX = p.standIn("newer", '-DVERSION="codex-cli 2"');
    assert.match(p.refused("run", "models"), /Authorize a new comparison/);
    p.env.SHEEP_FACTORY_CODEX = codex;
    assert.equal(p.count("claim"), 0);

    const before = active(p.store);
    const run = p.live("run", "models");
    assert.equal(run.state, "complete", JSON.stringify(run.trials));
    assert.equal(run.report.wins, 2);
    assert.deepEqual(run.tokens, { used: 8800, ceiling: 20000, unknown: 0 });
    assert.ok(Math.abs(run.estimatedUsd - 8 * 0.0182) < 1e-9);
    for (const trial of run.trials) {
      assert.equal(trial.status, "complete");
      assert.equal(trial.commit, p.commit);
      assert.deepEqual(trial.usage, { input: 1000, cached: 200, output: 100 });
      assert.equal("costUsd" in trial, false);
      assert.equal(trial.provenance.worker, "builder");
      assert.equal(trial.provenance.scorer.name, "node-test-tap-v1");
      assert.equal(
        trial.provenance.configuration.harness.model,
        trial.arm === "baseline" ? "gpt-6.2-sol" : "gpt-5-mini",
      );
    }
    assert.equal(p.live("run", "models").digest, run.digest);
    assert.equal(p.count("claim"), 8);

    assert.deepEqual(p.cmd("benchmark", "list"), []);
    const { improve } = p.cmd("panel", "improve").result;
    assert.deepEqual(improve.benchmarks, []);
    assert.equal(improve.live[0].id, "models");
    assert.equal(improve.live[0].tokens.used, 8800);
    assert.equal("approval" in improve.live[0], false);
    assert.deepEqual(review(p.store).benchmarks, []);
    assert.deepEqual(active(p.store), before);
    assert.throws(
      () => p.store.db.exec("DELETE FROM live_events"),
      /immutable live event/,
    );
  },
);

test("a live comparison stops at its token or trial ceiling", mac, (t) => {
  const p = setup(t);
  p.authorize("tokens", 8, 2000);
  const tokens = p.live("run", "tokens");
  assert.equal(tokens.state, "budget");
  assert.equal(tokens.trials.length, 2);
  assert.equal(tokens.tokens.used, 2200);
  p.authorize("trials", 1, 20000);
  const trials = p.live("run", "trials");
  assert.equal(trials.state, "budget");
  assert.equal(trials.trials.length, 1);
  assert.equal(p.live("run", "trials").trials.length, 1);
  p.authorize("stopped", 8, 20000);
  assert.equal(p.live("cancel", "stopped").state, "canceled");
  assert.equal(p.live("run", "stopped").trials.length, 0);
  assert.equal(p.count("claim"), 3);
});

test("a live comparison stops when a trial reports no usage", mac, (t) => {
  const p = setup(t);
  p.env.SHEEP_FACTORY_CODEX = p.standIn("silent", "-DNO_USAGE");
  p.authorize("silent", 8, 20000);
  const run = p.live("run", "silent");
  assert.equal(run.state, "unmeasured");
  assert.equal(run.trials.length, 1);
  assert.equal(run.trials[0].usage, null);
  assert.equal(run.tokens.unknown, 1);
  assert.equal(p.live("run", "silent").trials.length, 1);
  assert.equal(p.count("claim"), 1);
});

test("an interrupted live trial is never requested twice", mac, async (t) => {
  const p = setup(t);
  p.env.SHEEP_FACTORY_CODEX = p.standIn("slow", "-DHANG");
  p.authorize("crashed", 8, 20000);
  const child = spawn(
    process.execPath,
    [cli, "benchmark", "live", "run", "crashed"],
    { cwd: p.root, env: p.env, stdio: "ignore" },
  );
  t.after(() => child.kill("SIGKILL"));
  const exited = once(child, "exit");
  for (let i = 0; i < 200 && p.count("claim") === 0; i++) await sleep(50);
  assert.equal(p.count("claim"), 1);
  assert.equal(showLive(p.store, "crashed").state, "running");
  assert.match(p.refused("run", "crashed"), /Another process is running/);
  child.kill("SIGKILL");
  await exited;
  const run = p.live("run", "crashed");
  assert.equal(run.state, "inspection");
  assert.match(run.inspect.reason, /will not be sent again/);
  assert.equal(run.tokens.unknown, 1);
  assert.equal(p.count("claim"), 1);
  assert.equal(p.count("trial"), 0);
  assert.equal(listLive(p.store)[0]!.state, "inspection");

  p.env.SHEEP_FACTORY_CODEX = p.standIn("quick");
  const { plan } = p.authorize("answered", 1, 20000);
  const insert = (kind: string, payload: unknown) =>
    p.store.db
      .prepare("INSERT INTO live_events VALUES(?,?,?,?,?,?,?)")
      .run(
        p.store.projectId,
        "answered",
        kind,
        plan.order[0].ordinal,
        new Date().toISOString(),
        JSON.stringify(payload),
        digestOf({ kind, payload }),
      );
  insert("claim", { ...plan.order[0], pid: child.pid });
  insert("answer", {
    usage: { input: 70, cached: 0, output: 7 },
    edits: null,
    detail: "Invalid builder response.",
  });
  assert.equal(showLive(p.store, "answered").state, "interrupted");
  const resumed = p.live("run", "answered");
  assert.equal(resumed.state, "budget");
  assert.equal(resumed.tokens.used, 77);
  assert.equal(p.count("claim"), 2);
});
