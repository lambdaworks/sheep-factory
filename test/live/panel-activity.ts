import { drawPreview } from "../../src/delivery/preview.ts";
import {
  captureDirectory,
  verifyPanelSize,
  checkScreens,
} from "../support/visual.ts";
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

import {
  batches,
  frames,
  fixture,
  steps,
  sections,
  selectedScreens,
  type Screen,
} from "../support/visual-plan.ts";

const selected = selectedScreens();
const groups = selected
  ? batches(
      selected.filter((s) => s.section !== "workflow"),
      process.env.FACTORY_VISUAL_ISOLATED === "1",
    )
  : sections.map(([name]) =>
      frames.filter((f) => f.section === name.toLowerCase()),
    );
for (const group of groups) {
  const section = selected
    ? group.map((f) => f.id).join(" ")
    : sections.find(([name]) => name.toLowerCase() === group[0]?.section)?.[0];
  const profile = fixture(group[0]!);
  test(
    section + " renders distinct native frames without submitting work",
    async (t) => {
      const { home, prepare, open, call, store, project } = privateDesktop(t);
      const path = prepare();
      let draft;
      if (
        group.some(
          ({ section }) =>
            !["work", "launch", "machines", "improve", "evaluation"].includes(
              section,
            ),
        )
      ) {
        const db = new Store(store, Date.now, project);
        try {
          const folder = join(project, ".factory");
          cpSync("examples/reminders", folder, { recursive: true });
          if (profile === "blueprint") branchFixture(project);
          if (profile === "runner") {
            mkdirSync(join(folder, "runners"));
            writeFileSync(
              join(folder, "runners/backend.yaml"),
              "platform: {os: macos, arch: aarch64}",
            );
            const config = join(folder, "factory.yaml"),
              builder = join(folder, "workers/builder/worker.md");
            const source =
              "format: cursor, repository: {owner: example, name: reminders}";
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
          if (profile === "import") {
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
            ...(profile === "quality" ? { quality: improveQuality() } : {}),
          }),
      );

      const output = new Map<string, string>();
      for (const { section } of group)
        if (!output.has(section))
          output.set(section, captureDirectory(path, section));
      installFrames(home, path, group);
      const { remote, waitFor } = await open();
      const shots: string[] = [];
      const seen = new Set<string>();
      const repeated: string[] = [];
      for (const { id: name, section } of group) {
        await waitFor(name, 60000, () =>
          remote("shot", join(home, "wake.png")),
        );
        if (/^G(19|2[0-3])$/.test(name)) await delay(500);
        const file = join(output.get(section)!, name + ".png");
        remote("shot", file);
        const png = readFileSync(file);
        assert.ok(
          png.length > 1000 && png.readUInt32BE(0) === 0x89504e47,
          name,
        );
        const content =
          section + createHash("sha256").update(png).digest("hex");
        if (seen.has(content)) repeated.push(name);
        seen.add(content);
        shots.push(file);
        console.log(file);
        writeFileSync(join(home, name + ".saved"), name);
      }
      await waitFor("done");
      verifyPanelSize(home);
      checkScreens(home, shots);
      assert.deepEqual(repeated, [], "Repeated frames " + repeated.join(", "));
      assert.equal(call("delivery", "list").length, 0);
    },
  );
}

function installPreviews(home: string, dir: string) {
  const folder = "data/sheep-factory-previews";
  mkdirSync(join(home, folder), { recursive: true });
  const card =
    '<svg xmlns="http://www.w3.org/2000/svg" width="360" height="150"><rect width="360" height="150" rx="14" fill="#e8f1ec"/><circle cx="46" cy="75" r="16" fill="#2c7a57"/><path d="M39 75l5 6 10-12" fill="none" stroke="#ffffff" stroke-width="3"/><text x="80" y="70" font-family="Helvetica" font-size="20" fill="#17342a">Reminder saved</text><text x="80" y="96" font-family="Helvetica" font-size="14" fill="#4d6b60">Tomorrow at 09:00</text></svg>';
  const sources = [
    {
      type: "mermaid",
      source:
        "flowchart LR\n  A[Retry arrives] --> B{ID already saved?}\n  B -->|Yes| C[Return saved reminder]\n  B -->|No| D[Save one reminder]",
    },
    { type: "svg", source: card },
    {
      type: "mermaid",
      source:
        "gantt\n  title Rollout\n  section Fix\n  ID check :a1, 2026-01-05, 2d\n  Clean up :after a1, 3d",
    },
  ] as const;
  const previews = sources.map(({ type, source }, i) => {
    const drawn = drawPreview(type, source);
    if (!("svg" in drawn)) return { source, ...drawn };
    const path = folder + "/" + i + ".svg";
    writeFileSync(join(home, path), drawn.svg);
    return { source, path, width: drawn.width, height: drawn.height };
  });
  writeFileSync(
    join(dir, "capture-previews.js"),
    "export default " + JSON.stringify(previews) + ";",
  );
}

function installFrames(home: string, path: string, group: Screen[]) {
  const dir = join(home, "mods/sheep-factory");
  if (group.some(({ id }) => id === "F58" || id === "F34")) {
    const ui = join(dir, "ui.js");
    writeFileSync(
      ui,
      readFileSync(ui, "utf8").replace(
        "else body.overflow_y_scrollbar();",
        "else body.overflow_y_scrollbar(); if(v.settingsScroll)body.track_scroll(v.settingsScroll);",
      ),
    );
  }
  const copy = (name: string) =>
    readFileSync(
      new URL("../support/capture-" + name + ".js", import.meta.url),
    );
  for (const [section] of sections) {
    const file = "capture-" + section.toLowerCase() + ".js";
    writeFileSync(join(dir, file), copy(section.toLowerCase()));
  }
  installPreviews(home, dir);
  const names = [...new Set(group.map((s) => s.section))];
  const imports = names.map(
    (name) =>
      "import {frame as " + name + '} from "./capture-' + name + '.js";',
  );
  const items = group.map(
    ({ id, section }) =>
      '{id:"' +
      id +
      '",show:' +
      section +
      ",steps:" +
      JSON.stringify(steps(id)) +
      "}",
  );
  writeFileSync(
    join(dir, "frames.js"),
    imports.join("\n") + "\nexport const frames=[" + items.join(",") + "];",
  );
  writeFileSync(path, copy("frames"));
}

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
