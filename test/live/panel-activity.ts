import { captureDirectory, verifyPanelSize } from "../support/visual.ts";
import { createHash } from "node:crypto";
import assert from "node:assert/strict";
import { cpSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { privateDesktop } from "../support/desktop.ts";
import { panelData, improveQuality } from "../support/panel-data.ts";

import { git } from "../../src/delivery/git.ts";
import { branchFixture } from "../support/blueprint.ts";
import { Store } from "../../src/storage/store.ts";
import { resolveFactory } from "../../src/factory/resolve.ts";
import { importFactory } from "../../src/factory/revisions.ts";
import { openEditor } from "../../src/factory/autosave.ts";

for (const [section, prefix, count] of [
  ["Navigation", "N", 11],
  ["Machines", "B", 3],
  ["Work", "W", 21],
  ["Improve", "I", 9],
  ["Factory", "F", 44],
  ["Automations", "T", 11],
  ["Events", "E", 5],
  ["Blueprints", "P", 12],
  ["Gates", "G", 15],
  ["Runners", "R", 8],
  ["Imports", "C", 6],
  ["Evaluation", "V", 5],
] as const)
  test(
    section + " renders distinct native frames without submitting work",
    async (t) => {
      const { home, prepare, open, call, store, project } = privateDesktop(t);
      const path = prepare();
      let draft;
      if (
        prefix === "C" ||
        prefix === "R" ||
        prefix === "F" ||
        prefix === "N" ||
        prefix === "T" ||
        prefix === "E" ||
        prefix === "G" ||
        prefix === "P"
      ) {
        const db = new Store(store, Date.now, project);
        try {
          const folder = join(project, ".factory");
          cpSync("examples/reminders", folder, { recursive: true });
          if (prefix === "P" || prefix === "G") branchFixture(project);
          if (prefix === "R") {
            mkdirSync(join(folder, "runners"));
            writeFileSync(
              join(folder, "runners/backend.yaml"),
              "platform: {os: macos, arch: aarch64}",
            );
            const config = join(folder, "factory.yaml"),
              builder = join(folder, "workers/builder/worker.md");
            const source =
              "format: sheep-paths-v1, repository: {owner: example, name: reminders}";
            writeFileSync(
              config,
              readFileSync(config, "utf8").replace(
                "workerDefaults:",
                `hooks: [{${source}, path: protect, strict: true}]
workerDefaults:
  hooks: [{${source}, path: audit}]`,
              ),
            );
            writeFileSync(
              builder,
              readFileSync(builder, "utf8").replace(
                "workerRole:",
                "runner: backend\nworkerRole:",
              ),
            );
          }
          const repositories: Record<string, string> = {};
          if (prefix === "C") {
            const repo = join(home, "shared");
            mkdirSync(join(repo, "workers/builder"), { recursive: true });
            mkdirSync(join(repo, "automations/nightly"), { recursive: true });
            writeFileSync(
              join(repo, "workers/builder/worker.md"),
              "---\nworkerRole: implement\n---\nPrefer small patches. {{additional_instructions}}\n",
            );
            writeFileSync(
              join(repo, "automations/nightly/automation.md"),
              "---\ntriggers: [{provider: custom, event: build.ready}]\n---\nReview this build.\n",
            );
            git(repo, "init", "-qb", "main");
            git(repo, "add", ".");
            git(repo, "commit", "-qm", "Library");
            repositories["github:acme/components"] = repo;
            mkdirSync(join(folder, "imports"));
            writeFileSync(
              join(folder, "imports/tools.yaml"),
              "source: acme/components@main\nworkers: {include: [builder]}\nautomations: {include: [nightly]}\n",
            );
            writeFileSync(
              join(folder, "workers/builder/worker.md"),
              "---\nextends: tools/builder\n---\nFollow the local conventions.\n",
            );
          }
          const { revision } = importFactory(
            db,
            resolveFactory(folder, { repositories }),
            true,
          );
          draft = openEditor(db, { source: revision });
          assert.ok(draft.form);
        } finally {
          db.close();
        }
      }
      writeFileSync(
        join(home, "mods/sheep-factory/data.js"),
        "export default " +
          JSON.stringify({
            ...panelData(),
            draft,
            ...(prefix === "I" || prefix === "V"
              ? { quality: improveQuality() }
              : {}),
          }),
      );
      const copy = (name: string) =>
        readFileSync(
          new URL("../support/capture-" + name + ".js", import.meta.url),
        );
      writeFileSync(
        join(home, "mods/sheep-factory/frames.js"),
        copy(section.toLowerCase()),
      );
      if (prefix === "G")
        for (const name of ["automations", "events"])
          writeFileSync(
            join(home, "mods/sheep-factory/capture-" + name + ".js"),
            copy(name),
          );
      if (prefix === "V")
        for (const name of ["improve", "work"])
          writeFileSync(
            join(home, "mods/sheep-factory/capture-" + name + ".js"),
            copy(name),
          );
      if (
        prefix === "C" ||
        prefix === "R" ||
        prefix === "N" ||
        prefix === "P" ||
        prefix === "G"
      )
        for (const name of ["factory", "work"])
          writeFileSync(
            join(home, "mods/sheep-factory/capture-" + name + ".js"),
            copy(name),
          );
      writeFileSync(path, copy("frames"));

      const output = captureDirectory(path, section.toLowerCase());
      const { remote, waitFor } = await open();
      console.log("Native " + section + " screenshots in " + output);
      const seen = new Set<string>();
      const repeated: string[] = [];
      for (let i = 1; i <= count; i++) {
        const name = prefix + String(i).padStart(2, "0");
        await waitFor(name);
        await delay(450);
        const file = join(output, name + ".png");
        remote("shot", file);
        const png = readFileSync(file);
        assert.ok(
          png.length > 1000 && png.readUInt32BE(0) === 0x89504e47,
          name,
        );
        const content = createHash("sha256").update(png).digest("hex");
        if (seen.has(content)) repeated.push(name);
        seen.add(content);
        writeFileSync(join(home, name + ".saved"), name);
      }
      await waitFor("done");
      verifyPanelSize(home);
      assert.deepEqual(repeated, [], "Repeated frames " + repeated.join(", "));
      assert.equal(call("delivery", "list").length, 0);
    },
  );

for (const section of ["Workflow", "Automations"])
  test(
    "native " +
      section +
      " autocomplete filters, dismisses and replaces only the selected token",
    async (t) => {
      const { home, prepare, open, store, project } = privateDesktop(t);
      const path = prepare();
      const db = new Store(store, Date.now, project);
      try {
        const folder = join(project, ".factory");
        cpSync("examples/reminders", folder, { recursive: true });
        const { revision } = importFactory(db, resolveFactory(folder), true);
        const draft = openEditor(db, { source: revision });
        const data = {
          ...panelData(),
          activeRevision: revision,
          projectId: draft.projectId,
        };
        writeFileSync(
          join(home, "mods/sheep-factory/data.js"),
          "export default " + JSON.stringify({ data, draft }),
        );
      } finally {
        db.close();
      }
      writeFileSync(
        path,
        `
import Factory from "./controller.js";
import {checking,writeTextFile,appHome} from "herdr";
import fixture from "./data.js";
import {editorReply} from "./views/factory-editor.js";
import {completeSource} from "./views/source-scope.js";
import {bindCompletions} from "./views/autocomplete.js";
export default class CompletionTest extends Factory {
  refresh(){}
  render(cx){
    try { return super.render(cx); }
    catch(error){this.renderError=String(error);throw error;}
  }
  init(props,cx){
    super.init(props,cx);
    if(checking())return;
    cx.timer.after(150,c=>c.spawn(async cx=>{
      try {
        this.startTest(cx);
        cx.notify();
        await writeTextFile(appHome()+"/editor-ready","ok",null);
      }
      catch(error) {await writeTextFile(appHome()+"/failure",String(error),null);}
    }));
  }
  startTest(cx){
    // Desktop exposes action dispatch but no synthetic keypress API.
    // Exercise the actual key-to-action mapping as well as the native edit.
    const actions=new Map();
    bindCompletions({bind_keys(bindings){
      for(const {keystroke,action} of bindings)actions.set(keystroke,action);
    }});
    const dispatch=key=>{
      editor.focus();
      window.dispatch_action(actions.get(key));
    };
    const {data,draft}=fixture;
    const section="${section}";
    const automation=section==="Automations";
    const path=automation?"automations/test/automation.md":"factory.yaml";
    if(automation)draft.edits.push({path,content:"---\\nworker: builder\\ntriggers: [{provider: custom, event: example}]\\n---\\nReview changes.\\n"});
    Object.assign(this.state,{data,page:"Blueprint",online:false,factorySection:section,requestedFile:path});
    editorReply(this,cx,{command:"openFactoryDraft",projectId:data.projectId},draft);
    if(automation)Object.assign(this.factoryEdit.automation,{source:true,path});
    const file=this.factoryEdit.file,editor=file.editor,original=completeSource(file);
    const at=editor.value().indexOf("builder");
    let step=0,started=Date.now();
    // Wait for each native action or completion timer to settle before checking
    // its result. Dispatch each keystroke once, even on a slow machine.
    const settled=()=> {
      switch(step){
      case 2: case 4: case 6: case 9: return !!file.completion;
      case 3: case 5: case 8: return !file.completion;
      case 7: return file.completion?.index===1;
      default: return true;
      }
    };
    cx.timer.every(400,c=>{
      const report=(key,message)=>c.spawn(async()=>await writeTextFile(appHome()+"/"+key,message,null));
      try{
        if(this.renderError)throw Error(this.renderError);
        if(step===0 && !this.sourceSize){
          if(Date.now()-started>8000)throw Error("Source editor was never laid out for "+section);
          return;
        }
        if(!settled() && Date.now()-started<2000)return;
        started=Date.now();
        switch(step++){
        case 0:
          editor.focus();
          editor.set_selected_range({start:at,end:at+7});
          break;
        case 1:
          editor.replace("bu");
          break;
        case 2:
          if(file.completion?.items[0]?.label!=="builder")throw Error("No worker completion at "+JSON.stringify(editor.selected_range()));
          dispatch("escape");
          break;
        case 3:
          if(file.completion)throw Error("Dismiss failed");
          dispatch("ctrl-space");
          break;
        case 4:
          if(!file.completion)throw Error("Manual trigger failed");
          dispatch("enter");
          break;
        case 5:
          if(completeSource(file)!==original||file.completion)throw Error("Replacement failed at "+JSON.stringify(editor.selected_range()));
          editor.set_selected_range({start:at,end:at+7});
          editor.replace("");
          break;
        case 6:
          if(file.completion?.items.length!==3)throw Error("Expected all three workers");
          dispatch("down");
          break;
        case 7:
          if(file.completion?.items[file.completion.index].label!=="foreman")throw Error("Down failed");
          dispatch("tab");
          break;
        case 8:
          if(completeSource(file)!==original.replace("worker: builder","worker: foreman"))throw Error("Tab failed");
          editor.set_selected_range({start:at,end:at+7});
          editor.replace("bu");
          break;
        case 9:
          if(!file.completion)throw Error("Expected a filtered worker");
          editor.set_selected_range({start:0,end:0});
          dispatch("enter");
          break;
        case 10:
          if(completeSource(file)!==original.replace("worker: builder","worker: bu"))throw Error("Applied a stale suggestion");
          report("done","ok");
        }
      }catch(e){step=11;report("failure",String(e))}
    });
  }
}
`,
      );
      const { waitFor, remote } = await open();
      // An occluded test window can defer layout until a frame is requested.
      await waitFor("editor-ready", 10000);
      await delay(450);
      remote("shot", join(home, "autocomplete.png"));
      await waitFor("done", 25000);
    },
  );
