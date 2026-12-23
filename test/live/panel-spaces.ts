import assert from "node:assert/strict";
import {
  copyFileSync,
  cpSync,
  readFileSync,
  writeFileSync,
  existsSync,
} from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { seed } from "../../src/delivery/demo.ts";
import { create, drive } from "../../src/delivery/engine.ts";
import { importFactory } from "../../src/factory/revisions.ts";
import { resolveFactory } from "../../src/factory/resolve.ts";
import { install } from "../../src/panel/install.ts";
import { manage } from "../../src/projects/registry.ts";
import { Store } from "../../src/storage/store.ts";
import { localCore } from "../support/core.ts";
import { privateDesktop } from "../support/desktop.ts";
import { captureDirectory } from "../support/visual.ts";

test("Herdr opens a space tab and follows a native notification back to its exact patch", async (t) => {
  const { home, project, store, prepare, open } = privateDesktop(t);
  cpSync("examples/reminders", join(project, ".factory"), { recursive: true });
  const db = new Store(store, Date.now, project);
  t.after(() => db.close());
  importFactory(db, resolveFactory(join(project, ".factory")), true);
  manage(db, "counts", "on");
  const entry = prepare();
  const config = join(home, "mods/sheep-factory/config.js");
  const runner = readFileSync(config, "utf8");
  const { remote, waitFor } = await open(undefined, false);
  const original = readFileSync(join(home, "layouts/main.json"), "utf8");
  const current = join(home, "layouts/workspace.json");
  remote(
    "do",
    "layout.clone",
    JSON.stringify({ name: "main", as: "workspace" }),
  );
  const active = () =>
    JSON.parse(readFileSync(join(home, "shared.json"), "utf8")).layout;
  for (let i = 0; i < 100 && active() !== "workspace"; i++) await delay(100);
  assert.equal(active(), "workspace");
  const before = readFileSync(current, "utf8");
  assert.equal(install(home).layout, "workspace");
  const integrated = readFileSync(current, "utf8");
  assert.match(integrated, /sheep-factory-spaces/);
  assert.match(integrated, /sheep-factory-tabs/);
  assert.equal(install(home).layout, "workspace");
  assert.equal(readFileSync(current, "utf8"), integrated);
  assert.ok(!existsSync(join(home, "layouts/sheep-factory.json")));
  const output = captureDirectory(entry, "spaces");
  t.diagnostic("Native Spaces screenshots in " + output);
  assert.equal(readFileSync(join(home, "layouts/main.json"), "utf8"), original);
  writeFileSync(config, runner);
  const side = join(home, "mods/sheep-factory-spaces");
  copyFileSync(config, join(side, "config.js"));
  const fresh = join(home, "fresh");
  const another = join(home, "another");
  seed(fresh);
  seed(another);
  const spaces = join(side, "spaces.js");
  writeFileSync(
    spaces,
    readFileSync(spaces, "utf8").replace(
      "this.factorySpaces = new FactorySpaces(cx);",
      `this.factorySpaces = new FactorySpaces(cx);
    cx.timer.every(250, () => {
      const target = spaces().find(w => this.factorySpaces.setup(w)?.root === ${JSON.stringify(fresh)});
      if (!target || this.testMenu) return;
      this.testMenu = true;
      this.menu(target);
    });`,
    ),
  );
  const menus = join(side, "menus.js");
  writeFileSync(
    menus,
    readFileSync(menus, "utf8").replace(
      "this.options = options;",
      `this.options = options;
    if (options.factorySetup) cx.timer.every(500, () => {
      if (this.chosen) return;
      this.chosen = true;
      this.spaceItems().find(item => item.label === "Add factory…").action();
    });`,
    ),
  );
  const indicator = join(side, "factory-indicators.js");
  writeFileSync(
    indicator,
    'import {writeTextFile} from "herdr";\n' +
      readFileSync(indicator, "utf8")
        .replace("window()?.visible === false", "false")
        .replace(
          "this.rows = next;",
          `
    this.rows = next;
    for (const [id,row] of next) {
      if(row.project.projectId===${JSON.stringify(db.projectId)}&&!this.opened){
        this.opened=true;
        this.open(id,row.project);
      }
    }
    for(const token of this.alerts.keys()){
      if(!this.posted){
        this.posted=true;
        await writeTextFile(${JSON.stringify(join(home, "alert"))},"sheep-factory-spaces."+token,null);
      }
    }`,
        ),
  );
  writeFileSync(
    entry,
    readFileSync(entry, "utf8")
      .replace(
        "this.refresh(cx);",
        `
    this.refresh(cx);
    cx.timer.every(250,cx=>{
      const s=this.state;
      if(!this.space||s.loading||s.pending||!s.data||shared(visibleKey)?.projectId!==s.data.projectId)return;
      if(s.page==="Setup" && s.data.root===${JSON.stringify(fresh)}) {
        if (!s.picker) return this.keyboard(cx,"cmd-k");
        if (!s.picker.data || this.selectedSetup) return;
        const rows=s.picker.data.directory.projects;
        const target=rows.find(p=>p.root===${JSON.stringify(another)} && p.available && !p.revision);
        if (!target) return;
        this.selectedSetup=true;
        this.search.set_value(target.root);
        return this.openMatch(cx);
      }
      if(s.page==="Setup" && s.data.root===${JSON.stringify(another)} && !this.setupDone){
        this.setupDone=true;
        return cx.spawn(async()=>await writeTextFile(${JSON.stringify(join(home, "setup-done"))},this.starter.name.value(),null));
      }
      const key=s.data.detail?.runId==="retry"?"review":"inbox";
      if(this.lastMarker===key)return;
      this.lastMarker=key;
      cx.spawn(async cx=>await writeTextFile(${JSON.stringify(home)}+"/"+key,JSON.stringify({project:s.data.projectId,state:s.data.detail?.state,panes:panes().filter(p=>p.mod==="sheep-factory").length}),null));
    });`,
      )
      .replace(
        "import { eventExample }",
        'import {writeTextFile} from "herdr"; import { eventExample }',
      ),
  );
  await delay(1200);
  assert.equal(JSON.parse(remote("ls")).spaces.length, 0);
  remote(
    "do",
    "space.new",
    JSON.stringify({ folder: project, name: "Reminders" }),
  );
  assert.equal(JSON.parse(remote("status")).layout, "workspace");
  async function reached(file: string) {
    try {
      await waitFor(file);
    } catch (error) {
      remote("shot", join(output, "failure-" + file + ".png"));
      t.diagnostic(remote("status").slice(0, 1400));
      for (const name of [
        "sheep-factory-spaces",
        "sheep-factory-tabs",
        "layout",
      ]) {
        const path = join(home, name + ".error");
        if (existsSync(path))
          t.diagnostic(readFileSync(path, "utf8").slice(0, 600));
      }
      throw error;
    }
    return readFileSync(join(home, file), "utf8");
  }
  assert.deepEqual(JSON.parse(await reached("inbox")), {
    project: db.projectId,
    panes: 1,
  });
  remote("shot", join(output, "H10.png"));
  remote("do", "space.new", JSON.stringify({ folder: home, name: "Other" }));
  create(db, "retry");
  assert.equal(drive(db, localCore().core, "retry").state, "await_owner");
  const command = await reached("alert");
  await delay(450);
  remote("shot", join(output, "H11.png"));
  remote("do", command);
  assert.deepEqual(JSON.parse(await reached("review")), {
    project: db.projectId,
    panes: 1,
    state: "await_owner",
  });
  remote("shot", join(output, "H12.png"));
  remote(
    "do",
    "space.new",
    JSON.stringify({ folder: another, name: "Another" }),
  );
  remote(
    "do",
    "space.new",
    JSON.stringify({ folder: fresh, name: "Fresh", focus: false }),
  );
  assert.equal(await reached("setup-done"), "another");
  for (const folder of [fresh, another])
    assert.ok(!existsSync(join(folder, ".factory")));
  writeFileSync(current, integrated.replace('"root"', '"custom-root"'));
  install(home, true);
  assert.equal(
    readFileSync(current, "utf8"),
    before.replace('"root"', '"custom-root"'),
  );
  assert.equal(JSON.parse(remote("status")).layout, "workspace");
  assert.ok(!existsSync(join(home, "layouts/sheep-factory.json")));
});
