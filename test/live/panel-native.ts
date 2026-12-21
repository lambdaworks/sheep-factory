import { panelData } from "../support/panel-data.ts";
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
  const manifest = JSON.parse(readFileSync(join(dest, "mod.json"), "utf8"));
  assert.equal(manifest.title, "Sheep Factory");
  const entry = manifest.palette.find(
    (item: { command: string }) => item.command === "mod.open",
  );
  assert.equal(entry.title, manifest.title);
  assert.equal(entry.args.name, "sheep-factory");
  for (const name of ["sheep-factory", "crown-wave", "crown-wave-16"]) {
    assert.ok(existsSync(join(dest, "icons", name + ".svg")), name);
  }
  const file = join(dest, "main.js");
  const source = readFileSync(file, "utf8");
  const data = panelData();
  for (const page of [
    "Projects",
    "Remote",
    "MissingRemote",
    "Keys",
    "Setup",
    "Starter",
    "Demo",
    "Saved",
    "Work",
    "Runs",
    "Schedules",
    "ThresholdReview",
    "BuilderReview",
    "Experiments",
    "Revisions",
    "RevisionFiles",
    "RevisionReader",
    "Blueprint",
    "BuildStage",
    "ReviewStage",
    "OwnerRules",
    "SourceReader",
    "Editor",
    "AutomationLibrary",
    "AutomationNew",
    "AutomationVisual",
    "AutomationTrigger",
    "AutomationCustom",
    "AutomationOverrides",
    "AutomationSource",
    "AutomationError",
    "VisualStage",
    "VisualSkills",
    "VisualWorker",
    "VisualOwner",
    "VisualDefaults",
    "Restore",
    "PreviewBlueprint",
    "Quality",
    "FilteredQuality",
    "RejectChange",
    "ApprovedChange",
    "RunningTrial",
    "Improve",
    "Investigation",
    "New run",
    "Daily",
    "LaunchReview",
    "Advanced",
    "Detail",
    "Progress",
    "Checks",
    "Discard",
    "Exhausted",
    "Timeline",
    "Prior",
    "Raw",
    "LargePatch",
    "UnrecognizedPatch",
  ]) {
    const fixture = `if(checking()){
   this.narrow=true;Object.assign(this.state,{location:{cwd:"/tmp"},data:${JSON.stringify(data)},page:"${page}",online:true,selected:${page === "Detail" ? '"fix"' : "null"}});
   if(this.state.page==="Projects")this.state.data.directory={used:0,limit:2,projects:[{projectId:"project",root:"/demo",counts:1,runs:1,attention:0,available:true}],destinations:[{name:"test",snapshot:{machine:"example",at:"now",runs:[]}}]};
   if(this.state.page==="Schedules")this.state.schedules=[{id:"daily",enabled:false,spec:{adapter:"demo",time:"09:00",zone:"UTC",task:{task:"Fix reminders",seconds:30}},next:[],recent:[]}];
   if(["Projects","Remote","MissingRemote"].includes(this.state.page)){
     const page=this.state.page;
     const remote={name:"lab",projectId:"remote",snapshot:{machine:"Mac mini",identity:"cache",revision:"aaaaaaaaaaaaa",base:"bbbbbbbbbbbb",at:"2026-12-16T10:00:00Z",runs:[{runId:"example",state:"await_owner",terminal:"t123",updated:"2026-12-16T09:59:00Z"}]}};
     const directory={used:1,limit:2,projects:[{projectId:"here",root:"/local/project",available:true},{projectId:"else",root:"/other/project",available:true,counts:1,runs:3,attention:1},{projectId:"missing",root:"/old/project",available:false}],destinations:[remote]};
     Object.assign(this.state,{page:"Work",picker:{data:{...this.state.data,projectId:"here",machine:"Local",directory},remote:page==="Projects"?null:page==="Remote"?destinationKey(remote):"removed"}});
   }
   if(this.state.page==="Keys")Object.assign(this.state,{page:"Work",keys:true});
   if(this.state.page==="Revisions")this.state.data.history=this.state.data.improve;
   if(["RevisionFiles","RevisionReader"].includes(this.state.page)){
     const revision=this.state.data.graph.revision;
     if(this.state.page==="RevisionReader")this.state.source={revision,path:"skills/retry/SKILL.md",loaded:true};
     Object.assign(this.state,{page:"Revisions",revision});
   }
   if(this.state.page==="BuildStage")Object.assign(this.state,{page:"Blueprint",stageIndex:1});
   if(this.state.page==="ReviewStage")Object.assign(this.state,{page:"Blueprint",stageIndex:2});
   if(this.state.page==="OwnerRules")Object.assign(this.state,{page:"Blueprint",stageIndex:3});
   if(["VisualStage","VisualSkills","VisualWorker","VisualOwner","VisualDefaults"].includes(this.state.page)){
     const index={VisualStage:1,VisualSkills:1,VisualWorker:1,VisualOwner:3,VisualDefaults:4}[this.state.page];
     Object.assign(this.state,{page:"Blueprint",editing:true});
     const values={name:"test",model:"gpt-5",reasoning:"high",attempts:"3",threshold:"8.8",sampling:"100","1.model":"","1.fallback":"codex","1.reasoning":"inherit","1.instructions":"Fix requests","1.prompt":"Reproduce first",gate:"Review",rubric:"Verify",scorerModel:"herdr-checks-v1",passing:"0.8"};
     for(const i of [0,2])for(const field of ["model","reasoning","fallback","instructions","prompt"])values[i+"."+field]=values["1."+field];
     const form={values,stages:[{worker:"foreman"},{worker:"builder",promptFile:"stages/implement.md"},{worker:"reviewer"}],skills:[{worker:"",name:"retry",body:"Retry safely"}],scorer:"scorers/delivery/scorer.md"};
     form.workers=form.stages.map((stage,i)=>{
       values[i+".outputs"]="Report";
       stage.kind=["scope","build","review"][i];
       stage.file="workers/"+stage.worker+"/worker.md";
       return {name:stage.worker,role:["foreman","implement","review"][i],prefix:i+".",file:stage.file};
     });
     this.factoryEdit={files:[],token:null,source:this.state.data.activeRevision};
     this.factoryEdit.visual=visualState(this,form,index);
     if("${page}"==="VisualStage"){

       form.stages[1].kind="build";
       this.narrow=false;
       this.factoryEdit.visual.menu=true;
     }
     if("${page}"==="VisualWorker")this.factoryEdit.visual.pane="worker";
     if("${page}"==="VisualSkills")this.factoryEdit.visual.pane="skills";
     this.factoryEdit.visual.skills[0].expanded=true;
     this.state.catalog={source:"bundled",models:[{id:"gpt-5",levels:["low","medium"]},{id:"gpt-5.5",levels:["high"]}]};
     this.state.modelPicker=this.factoryEdit.visual.inputs[index===1?"1.model":index===3?"scorerModel":"model"];
   }
   if(this.state.page.startsWith("Automation")){
     const kind=this.state.page;
     Object.assign(this.state,{page:"Blueprint",editing:true,factorySection:"Automations"});
     const path="automations/nightly-review/automation.md";
     const content="---\\ndisplayName: Nightly review\\nenabled: true\\n"+(kind==="AutomationError"?"worker: builder\\nstage: review\\n":"")+"triggers:\\n  - provider: schedule\\n    event: cron_fired\\n    schedule: {cron: '0 2 * * 1-5'}\\n---\\nReview changes.\\n";
     const source=["AutomationSource","AutomationError"].includes(kind);
     const file={path,content,current:content,editor:source?EditorState.new({value:content,language:"markdown"}):null,offset:0};
     const panel=kind==="AutomationNew"?{kind:"New automation"}:kind==="AutomationOverrides"?{kind:"Worker overrides"}:kind==="AutomationTrigger"||kind==="AutomationCustom"?{kind:"Add trigger",index:1,triggerKind:kind==="AutomationCustom"?"Custom event":"Schedule"}:null;
     this.factoryEdit={file,files:[file],token:null,source:this.state.data.activeRevision,automation:{source,path:kind==="AutomationLibrary"||kind==="AutomationNew"?null:path,panel}};
   }
   if(this.factoryEdit?.automation)prepareAutomation(this);
   if(this.state.page==="Editor"){
     Object.assign(this.state,{page:"Blueprint",editing:true});
     const file={path:"factory.yaml",content:"",saved:"",editor:EditorState.new({value:"name: Example"})};
     this.factoryEdit={file,files:[file],token:null,source:this.state.data.activeRevision,diagnostic:{file:file.path,field:"/workerDefaults",line:1,message:"Choose a model."}};
   }
   if(this.state.page==="Restore"){
     Object.assign(this.state,{page:"Revisions",factoryReview:{kind:"restore",base:"base",candidate:"next",repository:{directory:".factory",writes:1,canActivate:true,activation:[],conflicts:[]},changes:[{path:"factory.yaml",kind:"Modified",patch:"--- a/factory.yaml\\n+++ b/factory.yaml\\n@@ -6,2 +6,2 @@\\n-    model: gpt-5\\n-    reasoningLevel: medium\\n+    model: gpt-6.3-astra\\n+    reasoningLevel: high"}]}});
   }
   if(this.state.page==="SourceReader")Object.assign(this.state,{page:"Blueprint",source:{revision:this.state.data.graph.revision,path:"factory.yaml",loaded:true}});
   if(this.state.page==="PreviewBlueprint"){
     Object.assign(this.state,{page:"Blueprint",revision:this.state.data.graph.revision});
     this.state.data.activeRevision="other";
   }
   if(this.state.page==="ThresholdReview")Object.assign(this.state,{page:"Work",review:this.state.data.changes[0],proposal:"draft",comparison:"report"});
   if(this.state.page==="BuilderReview")Object.assign(this.state,{page:"Work",review:this.state.data.changes[1],benchmark:"finished",comparison:"result"});
   if(this.state.page==="Improve")this.state.examples=true;
   if(this.state.page==="FilteredQuality")Object.assign(this.state,{page:"Quality",metric:"firstPass",showFilters:true,qualityOrigin:{proposal:"draft"}});
   if(this.state.page==="RejectChange")Object.assign(this.state,{page:"Improve",proposal:"draft",comparison:"report",rejecting:changeActions({...this.state,proposal:"draft",comparison:"report"}).key});
   if(this.state.page==="RunningTrial")Object.assign(this.state,{page:"Experiments",benchmark:"record-policy"});
   if(this.state.page==="ApprovedChange"){
     Object.assign(this.state,{page:"Experiments",benchmark:"finished",comparison:"result"});
     this.state.data.improve.benchmarks[0].decision=this.state.data.improve.history[0];
   }
   if(["Detail","Progress","Checks","Discard","Exhausted","Timeline","Prior","Raw","LargePatch","UnrecognizedPatch"].includes(this.state.page)){
     const page=this.state.page,r=this.state.data.detail;
     Object.assign(this.state,{selected:"fix",page:"Work"});
     if(page==="Progress")Object.assign(r,{state:"running",stage:"build",candidate:null,gate:null,review:null,check:null,regression:null,terminal:{terminal:"t123",executionId:"expected"}});
     if(page==="Exhausted")r.state="exhausted";
     if(page==="Checks"){
       r.review.findings=[{severity:"blocking",evidence:"Duplicate rows"}];
       r.canAccept=false;
       r.check={exit:1,log:"expected <value> & got </pre>\\n".repeat(100)};
     }
     if(page==="Prior")r.quality={corrections:[],gates:[{gateId:"past",action:"rework",attempt:1,digest:"first",shadow:{status:"disabled"}}],evidence:[{candidate:r.candidate,check:{log:"- test output"},review:r.review}]};
     if(page==="LargePatch")r.candidate.diff="diff --git a/README.md b/README.md\\n--- a/README.md\\n+++ b/README.md\\n@@ -1,450 +0,0 @@\\n"+"-A paragraph from a deleted document.\\n".repeat(450);
     if(page==="UnrecognizedPatch")r.candidate.diff="Binary files a/icon and b/icon differ";
     this.updateRun(r);
     if(page==="Raw")this.run.raw=true;
     if(page==="Prior"){this.run.tab="history";this.state.expanded="past";}
     if(page==="Checks"||page==="Timeline")this.run.tab=page.toLowerCase();
     if(page==="Discard")this.run.action="discard";
   }
   if(["Setup","Starter","Demo","Saved"].includes(this.state.page)){
     const mode=this.state.page;
     this.state.page="Setup";
     Object.assign(this.state.data,{activeRevision:null,revisions:mode==="Saved"?[{digest:"saved"}]:[],runs:[]});
     this.state.data.improve.benchmarks=[];
     this.state.data.improve.issue="Unbound";
     if(mode!=="Demo"){
       this.state.setup="create";
       this.starter=Object.fromEntries(["name","model","attempts","threshold","reasoning"].map(key=>[key,InputState.new({value:key==="reasoning"?"medium":key})]));
     }
     if(mode==="Demo")Object.assign(this.state,{setup:"demo",scenario:1});
   }
   if(this.state.page==="Investigation")Object.assign(this.state,{page:"Improve",proposal:"draft",discovery:"draft"});
   this.prepareRows(cx);this.newDraft("codex");
   if(this.state.page==="Daily"){
     this.state.page="New run";this.draft.daily=true;this.draft.advanced=true;
   }
   if(this.state.page==="Advanced"){
     this.state.page="New run";this.draft.advanced=true;
   }
   if(this.state.page==="LaunchReview"){
     this.state.page="New run";this.draft.daily=true;
     this.state.preview={input:{daily:{key:"daily",time:"09:00",zone:"UTC"},adapter:"codex",taskType:"Bug fix",task:{task:"Retry",acceptance:"One save",seconds:90}},next:["09:00"],base:"base",revision:"rev"};
   }
   return;
 }`;
    const js = (
      'import {prepareAutomation} from "./views/automations.js";import {visualState} from "./views/visual-editor.js";\n' +
      source
    ).replace(/if\s*\(checking\(\)\)\s*return;/, () => fixture);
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
