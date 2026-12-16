import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { install } from "../../src/panel/install.ts";
import { seed } from "../../src/delivery/demo.ts";
import { git } from "../../src/delivery/git.ts";

// This opt-in smoke test drives a private Desktop window. Only the folder
// provider and simulated actions differ from the installed mod.
test("isolated Herdr Desktop reopens the native panel during real delivery", async (t) => {
  const home = mkdtempSync("/private/tmp/hf-window-");
  const project = join(home, "reminders"),
    store = join(home, "store");
  const env = {
    ...process.env,
    HERDR_APP_HOME: home,
    HERDR_FACTORY_HOME: store,
  };
  const cli = join(process.cwd(), "src/cli.ts");
  const call = (...args: string[]) =>
    JSON.parse(
      execFileSync(process.execPath, [cli, ...args], {
        cwd: project,
        env,
        encoding: "utf8",
      }),
    );
  const { base } = seed(project);
  const { dest } = install(home);
  const path = join(dest, "main.js");
  const source = readFileSync(path, "utf8");
  const folder =
    'function location(){return {key:"fixture",cwd:' +
    JSON.stringify(project) +
    "}}";
  const testSource = source.replace(
    /function location\(\)\s*\{[^}]+\}/,
    folder,
  );
  assert.notEqual(source, testSource);
  renameSync(path, join(dest, "controller.js"));
  writeFileSync(join(dest, "controller.js"), testSource);
  // Desktop may recreate the login environment. Keep the test store explicit.
  const runner = join(home, "runner.mjs");
  writeFileSync(
    runner,
    `process.env.HERDR_FACTORY_HOME=${JSON.stringify(store)};await import(${JSON.stringify(cli)});`,
  );
  writeFileSync(
    join(dest, "config.js"),
    "export const node=" +
      JSON.stringify(process.execPath) +
      ",cli=" +
      JSON.stringify(runner) +
      ";",
  );
  writeFileSync(
    path,
    `
 import Factory from "./controller.js";
 import {writeTextFile,checking} from "herdr";
 export default class Smoke extends Factory{
   init(props,cx){
     super.init(props,cx);
     if(checking())return;
     let stopped=false;
     const mark=(key,value)=>{stopped=true;cx.spawn(async()=>await writeTextFile(${JSON.stringify(home)}+"/"+key,value,null))};
     cx.timer.every(350,cx=>{
       const s=this.state;
       if(stopped||s.pending||s.loading)return;
       if(s.error||s.notice)return mark("failure",s.error||s.notice);
       if(!s.data)return;
       if(!s.confirmed)return this.confirmProject(cx);
       if(!s.data.activeRevision){
         if(s.data.revisions.length){
           if(s.page!=="Blueprint"||!s.data.graph?.ready||!s.data.graph?.source)return mark("failure","Missing starter preview");
           return this.submit(cx,{command:"bind",revision:s.data.graph.revision});
         }
         if(s.page!=="Improve"||s.data.improve?.examples?.length!==2)return mark("failure","Missing setup choices");
         if(!this.setupVisible){
           this.setupVisible=Date.now();
           cx.spawn(async()=>await writeTextFile(${JSON.stringify(home)}+"/setup","ready",null));
           return;
         }
         if(Date.now()-this.setupVisible<2500)return;
         if(!s.setup)return this.setup(cx,"demo");
         if(s.setup==="demo")return this.setup(cx,"create");
         if(this.starter.name.value()!=="reminders")return mark("failure","Wrong starter project");
         return this.createFactory(cx);
       }
       const r=s.data.runs[0];
       if(!r){
         if(s.page!=="New run")return this.navigate(cx,"New run");
         this.started=true;
         return this.launch(cx);
       }
       if(this.started)return mark("launched",r.runId);
       if(s.page==="Quality"){
         if(this.filter.cohort!=="demo")return this.filterQuality(cx,"demo");
         const q=s.data.quality;
         if(q?.metrics.falsePositives.value!==1||q.cases[0]?.taskScore.label!=="needs-work")return mark("failure","Incorrect quality cohort");
         return this.navigate(cx,"Improve");
       }
       if(s.page==="Improve"){
         const data=s.data.improve;
         if(data.patterns.length||data.proposals.length||data.activationEnabled||data.examples[1].regressions.length!==2)return mark("failure","Unexpected improvement data");
         if(!s.examples){s.examples=true;cx.notify();return;}
         return mark("retained",this.retained);
       }
       if(!s.selected)return this.navigate(cx,"Runs",r.runId);
       const detail=s.data.detail;
       if(!detail)return;
       if(r.state==="await_owner"&&detail.canAccept){
         if(r.attempt===1){
           this.reasonKind="defect";this.reason.set_value("Test offline replay");
           return this.decide(cx,detail,"rework");
         }
         if(!this.reviewed){
            this.reviewed=Date.now();
            cx.spawn(async()=>await writeTextFile(${JSON.stringify(home)}+"/review","ready",null));
            return;
         }
         if(Date.now()-this.reviewed<5000)return;
         return this.decide(cx,detail,"accept");
       }
       if(r.state==="accepted"){this.retained=detail.branch;return this.navigate(cx,"Quality");}
       if(["failed","inspection"].includes(r.state))mark("failure",detail.reason||r.state);
     });
   }
 }`,
  );
  const layout = join(home, "layouts");
  mkdirSync(layout, { recursive: true });
  const backdrop = join(home, "mods", "hf-test-backdrop");
  mkdirSync(backdrop);
  writeFileSync(join(backdrop, "mod.json"), JSON.stringify({ place: "none" }));
  writeFileSync(
    join(backdrop, "main.js"),
    'import {View,div} from "gpui-kit"; export default class Backdrop extends View{ render(){return div().size_full().bg("#202329")} }',
  );
  writeFileSync(
    join(layout, "review-test.json"),
    JSON.stringify({
      id: "root",
      type: "block",
      content: { mod: "hf-test-backdrop" },
    }),
  );
  const app = spawn("herdr-app", [], { cwd: project, env, stdio: "ignore" });
  const socket = join(home, "herdr-app.sock");
  const remote = (...args: string[]) => {
    assert.ok(
      existsSync(socket) && app.exitCode === null && app.signalCode === null,
    );
    return execFileSync("herdr-app", args, {
      cwd: project,
      env,
      encoding: "utf8",
      timeout: 10000,
      stdio: "pipe",
    });
  };
  t.after(async () => {
    if (app.exitCode === null && app.signalCode === null) app.kill("SIGTERM");
    const runs = call("delivery", "list");
    for (const r of runs) {
      if (["running", "inspection"].includes(r.state))
        call("delivery", "cancel", r.runId);
      for (const address of new Set<string>(
        call("delivery", "history", r.runId)
          .map((e: { terminal: string }) => e.terminal)
          .filter(Boolean),
      )) {
        const terminal = JSON.parse(
          execFileSync("hc", ["get", "--json", address], { encoding: "utf8" }),
        );
        if (
          terminal.state === "finished" &&
          terminal.cwd.startsWith(store + "/stage-")
        )
          execFileSync("hc", ["rm", "--json", address]);
      }
    }
    rmSync(home, { recursive: true, force: true });
  });
  async function waitFor(file: string, timeout = 60000) {
    const deadline = Date.now() + timeout;
    while (!existsSync(join(home, file))) {
      if (existsSync(join(home, "failure")))
        throw Error(readFileSync(join(home, "failure"), "utf8"));
      if (existsSync(join(home, "herdr-factory.error")))
        throw Error(
          readFileSync(join(home, "herdr-factory.error"), "utf8").slice(0, 600),
        );
      if (
        app.exitCode !== null ||
        app.signalCode !== null ||
        Date.now() > deadline
      )
        throw Error(
          "Desktop did not reach " +
            file +
            " (exit " +
            app.exitCode +
            ", runs " +
            JSON.stringify(call("delivery", "list")) +
            ")",
        );
      await delay(150);
    }
  }
  await waitFor("herdr-app.sock", 30000);
  await delay(1000);
  remote("do", "layout.switch", JSON.stringify({ name: "review-test" }));
  const select = () =>
    remote("do", "mod.open", JSON.stringify({ name: "herdr-factory" }));
  select();
  await waitFor("setup");
  await delay(400);
  const setupImage = join(home, "setup.png");
  remote("shot", setupImage);
  assert.ok(readFileSync(setupImage).length > 1000);
  await waitFor("launched");
  assert.equal(call("factory", "status").generation, 1);
  const id = readFileSync(join(home, "launched"), "utf8");
  select();
  await delay(800);
  select();
  await waitFor("review", 120000);
  await delay(500);
  const image = join(home, "review.png");
  remote("shot", image);
  assert.ok(readFileSync(image).length > 1000);
  await waitFor("retained", 120000);
  const accepted = call("delivery", "show", id);
  assert.equal(accepted.state, "accepted");
  assert.equal(accepted.attempt, 2);
  assert.equal(
    git(project, "rev-parse", accepted.branch + "^{tree}"),
    accepted.candidate.tree,
  );
  assert.equal(git(project, "rev-parse", "HEAD"), base);
  t.diagnostic("Desktop accepted " + accepted.candidate.tree);
});
