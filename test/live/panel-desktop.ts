import { fixtureCatalog } from "../support/catalog.ts";
import { hostname } from "node:os";
import { Store } from "../../src/storage/store.ts";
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
import { benchmarkDemo } from "../../src/benchmark/demo.ts";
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
  const records = benchmarkDemo(join(home, "records")).root;
  const benchmark = (...args: string[]) =>
    JSON.parse(
      execFileSync(process.execPath, [cli, ...args], {
        cwd: records,
        env,
        encoding: "utf8",
      }),
    );
  benchmark("factory", "import", "baseline", "--bind");
  const candidate = benchmark("factory", "import", "candidate").revision;
  assert.equal(
    benchmark("benchmark", "run", "record-policy", "records", candidate).report
      .verdict,
    "eligible",
  );
  // Seed only the disposable local cache. The picker must never invoke SSH.
  const fixture = new Store(store, Date.now, records);
  try {
    const at = new Date(Date.now() - 180000).toISOString();
    const cached = {
      version: 1,
      projectId: "remote-records",
      identity: "demo",
      machine: "Mac mini",
      at,
      base,
      revision: candidate,
      capabilities: ["status"],
      runs: [
        {
          runId: "contact-import",
          state: "await_owner",
          updated: at,
          version: 3,
          terminal: "t37",
        },
      ],
    };
    fixture.db
      .prepare("INSERT INTO destinations VALUES(?,?,?,?,?,?)")
      .run(
        hostname(),
        "records-lab",
        "lab",
        "demo",
        cached.projectId,
        JSON.stringify(cached),
      );
  } finally {
    fixture.close();
  }
  const { dest } = install(home);
  const path = join(dest, "main.js");
  const source = readFileSync(path, "utf8");
  const folder = `let cwd=${JSON.stringify(project)};
     export function switchFixture(){cwd=${JSON.stringify(records)}}
     function location(){return {key:cwd,cwd}}`;
  const testSource = source.replace(
    /function location\(\)\s*\{[^}]+\}/,
    folder,
  );
  assert.notEqual(source, testSource);
  renameSync(path, join(dest, "controller.js"));
  writeFileSync(join(dest, "controller.js"), testSource);
  // Desktop may recreate the login environment. Keep the test store explicit.
  const binary = fixtureCatalog(home);
  const runner = join(home, "runner.mjs");
  writeFileSync(
    runner,
    `process.env.HERDR_FACTORY_HOME=${JSON.stringify(store)};process.env.HERDR_FACTORY_CODEX=${JSON.stringify(binary)};await import(${JSON.stringify(cli)});`,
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
 import {addSkill} from "./views/visual-editor.js";
 import {chooseModel} from "./views/model-picker.js";
 import {modelIssue,effectiveSettings} from "./views/model-checks.js";
 import Factory,{switchFixture} from "./controller.js";
 import {changes,changeActions} from "./views/change-model.js";
 import {writeTextFile,checking} from "herdr";
 export default class Smoke extends Factory{
   render(cx){
     try{return super.render(cx)}
     catch(error){this.renderError=String(error);throw error}
   }
   init(props,cx){
     super.init(props,cx);
     if(checking())return;
     let stopped=false;
     const mark=(key,value)=>{stopped=true;cx.spawn(async()=>await writeTextFile(${JSON.stringify(home)}+"/"+key,value,null))};
     cx.timer.every(350,cx=>{
       const s=this.state;
       if(this.renderError)return mark("failure",this.renderError);
       if(stopped||s.pending||s.loading)return;
       if(s.error||s.notice)return mark("failure",s.error||s.notice);
       if(!s.data)return;
       if(!s.data.activeRevision){
         if(s.data.revisions.length){
           if(s.page!=="Blueprint"||!s.data.graph?.ready||!s.data.graph?.source)return mark("failure","Missing starter preview");
           if(!s.editing||!this.factoryEdit?.visual)return mark("failure","Setup did not open editable Visual");
           return this.bindBlueprint(cx,s.data.graph.revision);
         }
         if(s.page!=="Setup"||s.data.improve?.examples?.length!==2)return mark("failure","Missing setup choices");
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
       if(this.roundTrip){
         if(this.roundTrip==="returned"){
           if(s.page!=="Revisions"||s.data.root!==${JSON.stringify(records)}||!s.data.history?.undo)return mark("failure","Lost records revision context");
           return mark("retained",this.retained);
         }
         if(this.roundTrip==="reminders"){
           if(s.page!=="Improve"||s.data.root!==${JSON.stringify(project)}||!s.data.improve||this.draft)return mark("failure","Lost reminders navigation");
           if(!s.picker)return this.keyboard(cx,"cmd-k");
           this.roundTrip="returned";
           this.search.set_value("/records");
           return this.openMatch(cx);
         }
         if(!s.picker?.data)return mark("failure","Missing directory");
         if(!this.projectsShown){
           s.picker.data.machine="This Mac";
           cx.notify();
           this.projectsShown=Date.now();
           cx.spawn(async()=>await writeTextFile(${JSON.stringify(home)}+"/projects","ready",null));
           return;
         }
         if(Date.now()-this.projectsShown<2800)return;
         if(!s.picker.remote){
           this.search.set_value("records-lab");
           this.openMatch(cx);
           if(!s.picker.remote)return mark("failure","No cached report");
           this.keyboard(cx,"cmd-shift-n");
           if(this.draft)return mark("failure","Remote allowed New run");
           return;
         }
         this.keyboard(cx,"cmd-alt-b");
         this.search.set_value("/reminders");
         this.roundTrip="reminders";
         return this.openMatch(cx);
       }
       if(this.testingChange){
         if(s.page==="Work")return this.navigate(cx,"Improve");
         if(s.page==="Quality"){
           const q=s.data.quality;
           if(q.filters.revision!==s.data.activeRevision||q.filters.cohort!=="production"||q.filters.taskType!=="record identity"||q.cases.length)return mark("failure","Wrong quality link");
           this.visitedQuality=true;
           return this.back(cx);
         }
         if(this.checkFactory) {
           if(s.page==="Revisions" && s.revision){
             const b=s.data.graph;
             if(b?.revision!==s.revision || !b.source || b.revision===s.data.activeRevision)return mark("failure","Wrong revision details");
             if(!this.filesShown){
               this.filesShown=Date.now();
               cx.spawn(async()=>await writeTextFile(${JSON.stringify(home)}+"/files","ready",null));
               return;
             }
             if(Date.now()-this.filesShown<2000)return;
             if(!this.checkedFile){
               if(!s.source)return this.inspectSource(cx,b.revision,b.sources.indexOf(b.stages[1].workerSource));
               if(s.source.error)return mark("failure",s.source.error);
               if(!s.source.loaded)return;
               if(!this.source.value().length)return mark("failure","Empty worker source");
               this.checkedFile=true;
               return this.back(cx);
             }
             return this.showYaml(cx);
           }
           if(s.page==="Revisions"){
             if(!s.data.history?.undo||s.data.generation!==2)return mark("failure","Missing revision history");
             if(this.inspectedPrevious){
               this.roundTrip="picker";
               return this.keyboard(cx,"cmd-k");
             }
             return this.navigate(cx,"Revisions",null,s.data.history.undo.previous);
           }
           const b=s.data.graph;
           if(!b?.ready || s.page!=="Blueprint" || b.stages[1].promptSource!=="stages/implement.md")return mark("failure","Missing pinned stage");
           if(s.revision){
             if(s.editing)return mark("failure","Historical snapshot became editable");
             if(s.revision===s.data.activeRevision || b.revision!==s.revision)return mark("failure","Previous revision replaced active");
             if(!this.checkedYaml){
               if(!s.source)return this.showYaml(cx);
               if(s.source.error)return mark("failure",s.source.error);
               if(!s.source.loaded)return;
               if(s.source.path!=="factory.yaml" || s.source.revision!==s.revision || !this.source.value().includes("blueprint:"))return mark("failure","Wrong YAML revision");
               if(!this.yamlShown){
                 this.yamlShown=Date.now();
                 cx.spawn(async()=>await writeTextFile(${JSON.stringify(home)}+"/yaml","ready",null));
                 return;
               }
               if(Date.now()-this.yamlShown<2600)return;
               this.checkedYaml=true;
               return this.back(cx);
             }
             this.inspectedPrevious=true;
             return this.back(cx);
           }
           if(this.factoryEdit && !this.factoryEdit.visual){
             if(!this.factoryEdit.file.editor.value().includes("Keep the first record for each stable ID."))return mark("failure","Wrong skill content");
             this.inspectedSkill=true;
             return this.back(cx);
           }
           if(this.inspectedSkill){
             if(s.stageIndex!==1)return mark("failure","Lost builder after closing source");
             return this.navigate(cx,"Revisions");
           }
           if(!this.blueprintShown){
             if(!s.editing||!this.factoryEdit?.visual)return mark("failure","Active factory is not editable");
             s.stageIndex=1;this.factoryEdit.visual.index=1;cx.notify();
             this.blueprintShown=Date.now();
             cx.spawn(async()=>await writeTextFile(${JSON.stringify(home)}+"/blueprint","ready",null));
             return;
           }
           if(Date.now()-this.blueprintShown<3100)return;
           const file=b.stages[1].skills.retry;
           if(file!=="workers/builder/skills/retry/SKILL.md")return mark("failure","Missing worker override");
           return this.editFactory(cx,file);
         }
         const c=changes(s.data)[0];
         if(!c||c.id!=="record-policy")return mark("failure","Missing builder comparison");
         if(this.approved){
           if(c.status!=="Approved"||s.data.changes.length||c.decision.followup.status!=="pending")return mark("failure","Missing production follow-up");
           this.checkFactory=true;
           return this.navigate(cx,"Blueprint");
         }
         if(!c.ready)return mark("failure","Offline case should be eligible");
         if(s.page==="Improve"){
           if(!this.suggestionsShown){
             this.suggestionsShown=Date.now();
             cx.spawn(async()=>await writeTextFile(${JSON.stringify(home)}+"/suggestions","ready",null));
             return;
           }
           if(Date.now()-this.suggestionsShown<2400)return;
           return this.navigate(cx,"Experiments");
         }
         if(!s.benchmark){
           if(this.visitedQuality)return mark("failure","Lost the selected experiment");
           return this.openEvidence(cx,c);
         }
         const actions=changeActions(s);
         if(!actions?.approve)return mark("failure","Missing pinned approval");
         if(!this.changeShown){
           this.changeShown=Date.now();
           cx.spawn(async()=>await writeTextFile(${JSON.stringify(home)}+"/change","ready",null));
           return;
         }
         if(Date.now()-this.changeShown<2400)return;
         if(!this.visitedQuality)return this.openQuality(cx,c.quality);
         this.approved=true;
         return this.decideChange(cx,actions.key,"approve");
       }
       const r=s.data.runs[0];
       if(!r){
         if(s.data.generation===1){
           this.firstRevision=s.data.activeRevision;
           if(!s.editing||!this.factoryEdit)return mark("failure","Missing automatic editor");
           if(!this.invalid && this.factoryEdit.visual)return this.showYaml(cx);
           const draft=this.factoryEdit;
           if(!this.invalid){
             this.initialText=draft.file.editor.value();
             this.invalid=true;
             draft.file.editor.set_value(this.initialText.replace("maxAttempts: 3","maxAttempts: 0"));
             return;
           }
           if(!this.corrected){
             if(!draft.token||draft.saving)return;
             if(draft.diagnostic?.field!=="/x-herdr/maxAttempts")return mark("failure","Missing draft diagnostic");
             // The local schema check reports the same field after a pause in typing.
             if(draft.file.issues?.[0]?.field!=="/x-herdr/maxAttempts")return;
             // The status line follows the caret, which Desktop reports only by polling.
             const target=draft.file.issues[0].line;
             if(draft.file.cursorLine!==target){
               if(!this.cursorMoved){
                 this.cursorMoved=true;
                 const text=draft.file.editor.value();
                 const at=text.split("\\n").slice(0,target-1).join("\\n").length+1;
                 draft.file.editor.set_selected_range({start:at,end:at});
               }
               return;
             }
             draft.file.editor.set_value(this.initialText.replace("reasoningLevel: medium","reasoningLevel: high"));
             this.invalidToken=draft.token;
             this.corrected=true;
             return;
           }
           if(draft.token===this.invalidToken || draft.saving)return;
           if(!draft.token || draft.diagnostic)return mark("failure","Expected corrected saved draft");
           if(draft.file.issues?.length)return;
           if(!this.editorShown){
             this.editorShown=Date.now();
             cx.spawn(async()=>await writeTextFile(${JSON.stringify(home)}+"/editor","ready",null));
             return;
           }
           if(Date.now()-this.editorShown<2400)return;
           if(!this.visualOpened){
             this.visualOpened=true;
             return this.editFactory(cx,null,1);
           }
           if(!this.workerUpdated){
             const visual=draft.visual;
             if(!visual||visual.index!==1||visual.inputs.reasoning.value()!=="high")return mark("failure","Lost raw YAML settings");
             if(s.catalog?.source!=="bundled"||s.catalog.models.length!==3)return mark("failure","Missing local models");
             if(!this.modelList){
               s.modelPicker=visual.inputs["1.model"];
               this.modelList=Date.now();
               cx.notify();
               cx.spawn(async()=>await writeTextFile(${JSON.stringify(home)}+"/models","ready",null));
               return;
             }
             if(Date.now()-this.modelList<2300)return;
             if(!this.modelWarning){
               chooseModel(this,visual.inputs["1.model"],s.catalog.models[1].id,cx,{reasoning:visual.inputs["1.reasoning"],fallback:visual.inputs["1.fallback"]});
               const selected=effectiveSettings(visual.inputs,"1.");
               if(s.modelPicker!==visual.inputs["1.model"]||!modelIssue(s.catalog,selected)?.includes("high"))return mark("failure","Missing inherited reasoning warning");
               this.modelWarning=Date.now();
               cx.spawn(async()=>await writeTextFile(${JSON.stringify(home)}+"/warning","ready",null));
               return;
             }
             if(Date.now()-this.modelWarning<2300)return;
             s.modelPicker=null;
             this.workerUpdated=true;
             this.savedToken=draft.token;
             visual.inputs["1.reasoning"].set_value("medium");
             visual.inputs["1.prompt"].set_value("Reproduce duplicate reminders with a failing test, then fix the cause.");
             addSkill(this,cx,"builder","retry","Check repeated requests with the same ID.");
             return;
           }
           if(draft.token===this.savedToken)return;
           if(!this.visualShown){
             if(!draft.visual?.skills.some(skill=>skill.name.value()==="retry"))return mark("failure","Missing visual skill");
             this.visualShown=Date.now();
             cx.spawn(async()=>await writeTextFile(${JSON.stringify(home)}+"/visual","ready",null));
             return;
           }
           if(Date.now()-this.visualShown<2600)return;
           if(!this.checkedWorker){
             this.checkedWorker=true;
             return this.editFactory(cx,"workers/builder/worker.md");
           }
           if(!this.reopenedVisual){
             if(draft.visual||!draft.file.editor.value().includes("model: gpt-5"))return mark("failure","Missing visual model in Markdown");
             this.reopenedVisual=true;
             return this.editFactory(cx,null,1);
           }
           if(!s.factoryReview){
             if(!draft.visual?.inputs["1.prompt"].value().includes("duplicate reminders"))return mark("failure","Lost visual prompt");
             draft.visual.inputs["1.instructions"].set_value("Keep the change small and cover retries.");
             return this.factoryAction(cx,"review");
           }
           if(!this.diffShown){
             const diff=s.factoryReview.changes.map(change=>change.patch).join("\\n");
             if(!diff.includes("reasoningLevel: high")||!diff.includes("Keep the change small")||!diff.includes("skills/retry/SKILL.md"))return mark("failure","Missing diff");
             this.diffShown=Date.now();
             cx.spawn(async()=>await writeTextFile(${JSON.stringify(home)}+"/diff","ready",null));
             return;
           }
           if(Date.now()-this.diffShown<2400)return;
           return this.factoryAction(cx,"activate");
         }
         if(s.data.generation===2){
           if(s.data.history?.history[0]?.kind!=="manual"||this.factoryEdit)return mark("failure","Missing manual event");
           if(!s.factoryReview)return this.factoryAction(cx,"revision",this.firstRevision);
           if(s.factoryReview.kind!=="restore")return mark("failure","Missing restore review");
           return this.factoryAction(cx,"activate");
         }
         if(s.data.generation!==3||s.data.activeRevision!==this.firstRevision)return mark("failure","Wrong restored revision");
         if(s.page!=="New run")return this.navigate(cx,"New run");
         if(!this.formShown){
           this.formShown=Date.now();this.draft.adapter="codex";
           this.draft.task.set_value("Prevent duplicate reminders on retry.");
           this.draft.acceptance.set_value("Two saves with the same request ID create one reminder.");
           cx.notify();
           cx.spawn(async()=>await writeTextFile(${JSON.stringify(home)}+"/intake","ready",null));
           return;
         }
         if(Date.now()-this.formShown<2200)return;
         if(!this.scheduleChecked){
           if(!this.draft.daily){
             this.draft.daily=true;
             this.draft.scheduleName.set_value("check");
             return this.launch(cx);
           }
           if(s.preview?.next?.length!==3 || "files" in s.preview.input.task)return mark("failure","Bad schedule preview");
           if(!this.previewShown){
             this.previewShown=Date.now();
             cx.spawn(async()=>await writeTextFile(${JSON.stringify(home)}+"/preview","ready",null));
             return;
           }
           if(Date.now()-this.previewShown<2200)return;
           this.scheduleChecked=true;
           return this.back(cx);
         }
         this.draft.daily=false;
         this.draft.adapter="demo";
         this.started=true;
         return this.launch(cx);
       }
       if(this.started)return mark("launched",r.runId);
       if(s.page==="Quality"){
         if(this.filter.cohort!=="demo")return this.filterQuality(cx,"demo");
         const q=s.data.quality;
         if(q?.metrics.falsePositives.value!==1||q.cases[0]?.taskScore.label!=="needs-work")return mark("failure","Incorrect quality cohort");
         if(!this.qualityShown){
           this.qualityShown=Date.now();
           cx.spawn(async()=>await writeTextFile(${JSON.stringify(home)}+"/quality","ready",null));
           return;
         }
         if(Date.now()-this.qualityShown<2400)return;
         return this.navigate(cx,"Improve");
       }
       if(s.page==="Improve"){
         const data=s.data.improve;
         if(data.patterns.length||data.proposals.length||data.activationEnabled||data.examples[1].regressions.length!==2)return mark("failure","Unexpected improvement data");
         if(!s.examples){s.examples=true;cx.notify();return;}
         this.testingChange=true;
         switchFixture();
         return this.sync(cx);
       }
       if(!s.selected){
         if(s.page!=="Work"||s.data.changes?.length!==0)return mark("failure","Missing Work overview");
         if(r.state==="await_owner"){
           if(!this.workVisible){
             this.workVisible=Date.now();
             cx.spawn(async()=>await writeTextFile(${JSON.stringify(home)}+"/work","ready",null));
             return;
           }
           if(Date.now()-this.workVisible<2400)return;
         }else if(!["failed","inspection","accepted"].includes(r.state))return;
         return this.navigate(cx,"Work",r.runId);
       }
       const detail=s.data.detail;
       if(!detail)return;
       if(r.state==="await_owner"&&detail.canAccept){
         if(r.attempt===1){
           if(!this.feedback){
             this.beginDecision(cx,detail,"rework");
             if(this.run.action!=="rework")return mark("failure","Rework form unavailable");
             this.reasonKind="defect";this.reason.set_value("Test offline replay");
             this.feedback=Date.now();
             cx.spawn(async()=>await writeTextFile(${JSON.stringify(home)}+"/feedback","ready",null));
             return;
           }
           if(Date.now()-this.feedback<3000)return;
           return this.decide(cx,detail,"rework");
         }
         if(this.run.action||this.reason.value()||this.run.files.length!==2)return mark("failure","Attempt changed without fresh review");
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
  for (const step of [
    "editor",
    "models",
    "warning",
    "visual",
    "diff",
    "intake",
    "preview",
  ]) {
    await waitFor(step);
    await delay(400);
    const shot = join(home, step + ".png");
    remote("shot", shot);
    assert.ok(readFileSync(shot).length > 1000);
    assert.equal(call("delivery", "list").length, 0);
  }
  await waitFor("launched");
  assert.equal(call("factory", "status").generation, 3);
  const id = readFileSync(join(home, "launched"), "utf8");
  select();
  await delay(800);
  select();
  await waitFor("work", 120000);
  await delay(400);
  const overview = join(home, "work.png");
  remote("shot", overview);
  assert.ok(readFileSync(overview).length > 1000);
  await waitFor("feedback", 120000);
  await delay(450);
  const feedback = join(home, "feedback.png");
  remote("shot", feedback);
  assert.ok(readFileSync(feedback).length > 1000);
  await waitFor("review", 120000);
  await delay(500);
  const image = join(home, "review.png");
  remote("shot", image);
  assert.ok(readFileSync(image).length > 1000);
  for (const step of [
    "quality",
    "suggestions",
    "change",
    "blueprint",
    "files",
    "yaml",
    "projects",
  ]) {
    await waitFor(step);
    await delay(400);
    const shot = join(home, step + ".png");
    remote("shot", shot);
    assert.ok(readFileSync(shot).length > 1000);
  }
  await waitFor("retained", 120000);
  assert.equal(benchmark("factory", "status").activeRevision, candidate);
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
