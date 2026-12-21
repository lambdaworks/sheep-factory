import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
  cpSync,
  readFileSync,
  writeFileSync,
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
} from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { Store } from "../../src/storage/store.ts";
import { importFactory } from "../../src/factory/revisions.ts";
import { resolveFactory } from "../../src/factory/resolve.ts";
import { demoTask, seed } from "../../src/delivery/demo.ts";
import { create, decide } from "../../src/delivery/engine.ts";
import { openGate, save } from "../../src/delivery/records.ts";
import { quality } from "../../src/quality/report.ts";
import { scoreTask } from "../../src/quality/task.ts";

test("Core evaluates a completed task once in the sandbox using a stand-in model", async (t) => {
  const cwd = process.cwd(),
    base = realpathSync(mkdtempSync(join(tmpdir(), "hf-score-")));
  const repo = join(base, "project"),
    source = join(repo, ".factory"),
    binary = join(base, "fixture");
  const runId = randomUUID(),
    flag = process.env.SHEEP_FACTORY_MODEL_SCORES;
  seed(repo);
  cpSync("examples/reminders", source, { recursive: true });
  const file = join(source, "scorers/delivery/scorer.md");
  writeFileSync(
    file,
    readFileSync(file, "utf8").replace("herdr-checks-v1", "offline-judge"),
  );
  process.chdir(repo);
  const store = new Store(join(base, "store"));
  const terminals = () =>
    JSON.parse(
      execFileSync(
        "hc",
        ["ls", "--all", "--json", "--label", "factory.run=" + runId],
        { encoding: "utf8" },
      ),
    ).terminals;
  t.after(() => {
    if (flag === undefined) delete process.env.SHEEP_FACTORY_MODEL_SCORES;
    else process.env.SHEEP_FACTORY_MODEL_SCORES = flag;
    process.chdir(cwd);
    store.close();
    for (const term of terminals())
      if (term.state === "finished" && term.cwd === repo)
        execFileSync("hc", ["rm", "--json", term.address]);
    rmSync(base, { recursive: true, force: true });
  });
  process.env.SHEEP_FACTORY_MODEL_SCORES = "1";
  mkdirSync(join(store.root, "codex-login"), { mode: 0o700 });
  const response = JSON.stringify(
    JSON.stringify({ label: "clean", rationale: "Fixture verified." }),
  );
  execFileSync("/usr/bin/cc", ["-x", "c", "-", "-o", binary], {
    input: `
#include <stdio.h>
#include <string.h>
int main(int argc,char **argv){
 if(argc==2 && !strcmp(argv[1],"--version")){puts("codex-cli fixture");return 0;}
 char text[65537]={0};fread(text,1,65536,stdin);
 if(!strstr(text,"candidate diff")||!strstr(text,"Mark clean")||strstr(text,"private owner reason"))return 2;
 FILE *out=fopen("answer.json","w");if(!out)return 3;
 fputs(${response},out);return fclose(out);
}`,
  });
  importFactory(store, resolveFactory(source), true);
  const r = create(store, runId, demoTask, { binary, auth: "chatgpt" });
  const end = { to: "end", reason: "closed" };
  r.scope = {
    behavior: "save",
    reproduction: "retry",
    files: ["reminders.mjs"],
    routes: {
      accept: end,
      discard: end,
      rework: { to: "implement", reason: "repair" },
    },
  };
  r.candidate = {
    base: r.base,
    commit: r.base,
    tree: r.base,
    digest: "candidate",
    tests: ["retry.test.mjs"],
    diff: "candidate diff",
  };
  r.review = { summary: "ok", findings: [] };
  const check = {
    nodeVersion: process.version,
    durationMs: 8,
    argv: ["node", "--test"],
    log: "passed",
    exit: 0,
  };
  r.check = check;
  r.regression = { ...check, exit: 1 };
  openGate(r);
  save(store, r, "review_completed");
  const done = decide(store, runId, r.gate!, "discard", "private owner reason");
  assert.equal(done.state, "discarded");
  assert.equal(quality(store).cases[0]?.taskScore?.status, "pending");
  const deadline = Date.now() + 25000;
  while (
    Date.now() < deadline &&
    quality(store).cases[0]?.taskScore?.status === "pending"
  )
    await delay(100);
  assert.equal(quality(store).cases[0]?.taskScore?.label, "clean");
  scoreTask(store, runId, false);
  assert.equal(
    store.db
      .prepare("SELECT count(*) AS n FROM quality_events WHERE kind='started'")
      .get()?.n,
    1,
  );
  const list = terminals();
  assert.equal(list.length, 1);
  execFileSync("hc", ["wait", "--json", "--timeout", "5", list[0].address]);
});
