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
import { create, decide, drive } from "../../src/delivery/engine.ts";
import { active, importFactory } from "../../src/factory/revisions.ts";
import { resolveFactory } from "../../src/factory/resolve.ts";
import { install } from "../../src/panel/install.ts";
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
  const activeLayout = () =>
    JSON.parse(readFileSync(join(home, "shared.json"), "utf8")).layout;
  for (let i = 0; i < 100 && activeLayout() !== "workspace"; i++)
    await delay(100);
  assert.equal(activeLayout(), "workspace");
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
  const removable = join(home, "removable");
  seed(removable, { factory: true });
  const bound = new Store(store, Date.now, removable);
  t.after(() => bound.close());
  importFactory(bound, resolveFactory(join(removable, ".factory")), true);
  seed(fresh);
  seed(another);
  const spaces = join(side, "spaces.js");
  writeFileSync(
    spaces,
    'import { writeTextFile } from "herdr";\n' +
      readFileSync(spaces, "utf8")
        .replace(
          "g: this.git[key] ?? null",
          "g: w.folder?.startsWith(" +
            JSON.stringify(store + "/delivery-") +
            ") ? null : this.git[key] ?? null",
        )
        .replace(
          "this.factorySpaces = new FactorySpaces(cx);",
          `this.factorySpaces = new FactorySpaces(cx);
    const draw = this.row.bind(this);
    this.row = (item, ...args) => {
      if (item.w.name.startsWith("Run · ")) this.firstTree ??= !!item.tree;
      return draw(item, ...args);
    };
    cx.timer.every(250, cx => {
      if (this.firstTree !== undefined && !this.recordedTree) {
        this.recordedTree = true;
        cx.spawn(async () => await writeTextFile(${JSON.stringify(join(home, "nested"))}, String(this.firstTree), null));
      }
      const path = this.testMenu ? ${JSON.stringify(removable)} : ${JSON.stringify(fresh)};
      const target = spaces().find(w => this.factorySpaces.menuAction(w)?.root === path);
      if (!target || this.testMenu === path) return;
      this.testMenu = path;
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
    if (options.factoryAction) cx.timer.every(500, () => {
      if (this.chosen) return;
      this.chosen = true;
      this.spaceItems().find(item => item.label === (options.factoryAction.projectId ? "Remove factory…" : "Add factory…")).action();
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
      if(s.data.root===${JSON.stringify(removable)}) {
        const mark = (key,value) => cx.spawn(async()=>await writeTextFile(${JSON.stringify(home)}+"/"+key,value,null));
        if(s.removal?.error || s.removal?.review?.blocked)return mark("failure",s.removal.error||s.removal.review.blocked);
        if(s.removal?.review){
          if(this.confirmRemoval) return this.submit(cx,{command:"removeFactory",mode:s.removal.mode,comparison:s.removal.review.comparison});
          if(!this.reviewedRemoval){
            this.reviewedRemoval=Date.now();
            return mark("removal-mode",s.removal.mode);
          }
          if(Date.now()-this.reviewedRemoval < 2500)return;
          if(s.removal.mode==="disconnect"){
            s.removal.mode="delete";
            cx.notify();
            return mark("deletion-files",String(s.removal.review.files.length));
          }
          if(Date.now()-this.reviewedRemoval < 5000)return;
          this.keyboard(cx,"escape");
          this.reviewRemoval(cx);
          this.reviewedRemoval=null;
          this.confirmRemoval=true;
          return;
        }
        if(s.page==="Setup" && !s.data.activeRevision && !this.doneRemoval){
          this.doneRemoval=true;
          return mark("disconnected",s.data.discovered[0]);
        }
        return;
      }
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
      await waitFor(file, 60000, () => remote("shot", join(home, "wake.png")));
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
  const retry = drive(db, localCore().core, "retry");
  assert.equal(retry.state, "await_owner");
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
  const spaceNames = (): string[] =>
    JSON.parse(remote("ls")).spaces.map(
      (space: { name: string }) => space.name,
    );
  async function runSpace(present: boolean) {
    const shown = () => spaceNames().some((name) => name.startsWith("Run · "));
    for (let i = 0; i < 150 && shown() !== present; i++) await delay(200);
    assert.equal(shown(), present, JSON.stringify(spaceNames()));
  }
  await runSpace(true);
  assert.equal(await reached("nested"), "true");
  const names = spaceNames();
  assert.match(names[names.indexOf("Reminders") + 1]!, /^Run · /);
  remote("shot", join(output, "run-space.png"));
  decide(db, "retry", retry.gate!, "discard", "Desktop run tab check");
  assert.ok(!existsSync(retry.work));
  await runSpace(false);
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
  remote(
    "do",
    "space.new",
    JSON.stringify({ folder: removable, name: "Removable" }),
  );
  assert.equal(await reached("removal-mode"), "disconnect");
  remote("shot", join(output, "F59.png"));
  assert.ok(Number(await reached("deletion-files")) > 1);
  remote("shot", join(output, "F60.png"));
  assert.equal(await reached("disconnected"), join(removable, ".factory"));
  assert.equal(active(bound).activeRevision, null);
  assert.ok(existsSync(join(removable, ".factory/factory.yaml")));
  assert.ok(active(db).activeRevision);
  writeFileSync(current, integrated.replace('"root"', '"custom-root"'));
  install(home, true);
  assert.equal(
    readFileSync(current, "utf8"),
    before.replace('"root"', '"custom-root"'),
  );
  assert.equal(JSON.parse(remote("status")).layout, "workspace");
  assert.ok(!existsSync(join(home, "layouts/sheep-factory.json")));
});
