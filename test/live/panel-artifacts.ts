import { test } from "node:test";
import assert from "node:assert/strict";
import { cpSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { screenshot as validatePng } from "../../src/mcp/images.ts";
import { captureDirectory } from "../support/visual.ts";
import { create } from "../../src/delivery/engine.ts";
import { load } from "../../src/delivery/records.ts";
import { consume, prepare } from "../../src/delivery/stages.ts";
import { resolveFactory } from "../../src/factory/resolve.ts";
import { importFactory } from "../../src/factory/revisions.ts";
import { git } from "../../src/delivery/git.ts";
import { Store } from "../../src/storage/store.ts";
import { localCore } from "../support/core.ts";
import { privateDesktop } from "../support/desktop.ts";
import { screenshot, samplePng } from "../support/screenshot.ts";

test("the panel draws a real run's artifacts", async (t) => {
  const {
    home,
    project,
    store: root,
    prepare: panel,
    open,
  } = privateDesktop(t);
  const folder = join(project, ".factory");
  cpSync("examples/reminders", folder, { recursive: true });
  git(project, "add", ".factory");
  git(project, "commit", "-qm", "Factory");
  const path = panel();
  const outputDir = captureDirectory(path, "patch-images");
  const card = "card.png";
  const image = readFileSync("docs/images/05-review.png");
  const store = new Store(root, Date.now, project);
  try {
    importFactory(store, resolveFactory(folder), true);
    const { core } = localCore();
    create(store, "fix");
    while (load(store, "fix").state === "running") {
      const run = load(store, "fix");
      const job = prepare(store, run);
      core.launch(job);
      if (run.stage === "scope") {
        const file = join(job.directory, "result.json");
        const output = JSON.parse(readFileSync(file, "utf8"));
        output.payload.files.push(card);
        writeFileSync(file, JSON.stringify(output));
      }
      if (run.stage === "build") {
        writeFileSync(join(run.work, card), image);
        const file = join(job.directory, "result.json");
        const output = JSON.parse(readFileSync(file, "utf8"));
        output.payload.artifacts = [
          {
            name: "Flow",
            type: "mermaid",
            source: "flowchart LR\n  A[Retry] --> B[One reminder]",
            description: "How a retry is handled",
          },
          {
            name: "Unsafe",
            type: "svg",
            source:
              '<svg xmlns="http://www.w3.org/2000/svg" width="9" height="9"><script/></svg>',
            description: "Contains a script",
          },
          screenshot(job.directory),
        ];
        writeFileSync(file, JSON.stringify(output));
      }
      consume(store, run, job);
    }
    assert.equal(load(store, "fix").state, "await_owner");
  } finally {
    store.close();
  }
  writeFileSync(
    path,
    `
import Factory from "./controller.js";
import {appHome,checking,writeTextFile} from "herdr";
export default class ArtifactTest extends Factory {
  init(props,cx){
    super.init(props,cx);
    if(checking())return;
    let step=0;
    cx.timer.every(200,cx=>{
      const s=this.state;
      const loaded=[...this.previews.values()].filter(p=>!p.loading);
      const report=(name,value)=>cx.spawn(async()=>writeTextFile(appHome()+"/"+name,value,null));
      if(step===0 && s.data && !s.loading){step=1;this.navigate(cx,"Runs","fix");}
      else if(step===1 && loaded.length===4){
        step=2;
        this.reviewKeyboard(cx,"cmd-2");
        report("drawn",JSON.stringify(loaded));
      }
      else if(step===2 && this.run.tab==="artifacts"){
        step=3;
        this.reviewKeyboard(cx,"cmd-1");
        report("selected",this.run.tab);
      }
    });
  }
}
`,
  );
  const { remote, waitFor } = await open();
  const wake = () => remote("shot", join(home, "wake.png"));
  await waitFor("drawn", 45000, wake);
  const [patch, flow, unsafe, png] = JSON.parse(
    readFileSync(join(home, "drawn"), "utf8"),
  );
  assert.match(patch.id, /^patch:[a-f0-9]{64}:card\.png$/);
  assert.deepEqual(readFileSync(join(home, patch.path)), validatePng(image));
  await waitFor("selected", 10000, wake);
  assert.equal(readFileSync(join(home, "selected"), "utf8"), "patch");
  await delay(500);
  remote("shot", join(outputDir, "patch.png"));
  t.diagnostic("Native PNG review in " + outputDir);
  assert.deepEqual([png.width, png.height, png.source], [2, 3, undefined]);
  assert.equal(
    readFileSync(join(home, png.path)).toString("base64"),
    samplePng,
  );
  assert.ok(flow.path && flow.width > 0, JSON.stringify(flow));
  assert.match(readFileSync(join(home, flow.path), "utf8"), /One reminder/);
  assert.equal(unsafe.reason, "The image contains a script.");
  assert.equal(
    readdirSync(join(home, "data/sheep-factory-previews")).length,
    3,
  );
});
