import { test } from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { mkdtempSync, readFileSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { git } from "../../src/delivery/git.ts";
import { seed } from "../../src/delivery/demo.ts";
import { bindFactory, importFactory } from "../../src/factory/revisions.ts";
import { resolveFactory } from "../../src/factory/resolve.ts";
import { panelCommand } from "../../src/panel/bridge.ts";
import { commitCache } from "../../src/panel/commit-cache.ts";
import { Store } from "../../src/storage/store.ts";
import { localCore } from "../support/core.ts";

test("page reads return the same data as a full snapshot, and commit results follow HEAD", (t) => {
  const home = realpathSync(mkdtempSync(join(tmpdir(), "pages-")));
  const project = join(home, "project"),
    state = join(home, "state"),
    previous = process.cwd();
  t.after(() => {
    process.chdir(previous);
    rmSync(home, { recursive: true, force: true });
  });
  seed(project, { factory: true });
  process.chdir(project);
  const store = new Store(state);
  t.after(() => store.close());
  const { revision } = importFactory(
    store,
    resolveFactory(join(project, ".factory")),
  );
  bindFactory(store, revision);
  const read = (command: string, option?: string) => {
    const reply = panelCommand(state, localCore().core, command, option) as any;
    assert.equal(reply.ok, true, JSON.stringify(reply.error));
    return JSON.parse(JSON.stringify(reply.result));
  };
  const light = read(
    "pages",
    JSON.stringify({
      improve: true,
      history: true,
      quality: { cohort: "production" },
      details: ["missing-run"],
      draft: revision,
    }),
  );
  const improve = read("improve");
  assert.deepEqual(light.improve, improve.improve);
  assert.deepEqual(light.changes, improve.changes);
  assert.deepEqual(light.history, read("revisions").history);
  const { quality } = read("quality", '{"cohort":"production"}');
  assert.deepEqual(light.quality, quality);
  assert.deepEqual(light.details, []);
  assert.equal(light.draft.source, revision);
  assert.equal(light.activeRevision, revision);
  for (const option of [undefined, "{}", '{"other":1}', '{"detail":"none"}'])
    assert.equal(
      (panelCommand(state, localCore().core, "pages", option) as any).ok,
      false,
    );

  const first = read("snapshot");
  assert.equal(first.demo, undefined);
  assert.equal(first.committed.status, "current");
  assert.ok(first.graph.stages.every((s: any) => s.promptSource));
  assert.equal(
    commitCache(store, first.base)("probe", () => "first"),
    "first",
  );
  const file = join(state, "commit-cache", store.projectId + ".json");
  assert.equal(JSON.parse(readFileSync(file, "utf8")).commit, first.base);
  git(project, "rm", "-q", "reminders.mjs");
  git(project, "commit", "-qm", "Remove the reminders file");
  const second = read("snapshot");
  assert.notEqual(second.base, first.base);
  assert.equal(
    commitCache(store, second.base)("probe", () => "second"),
    "second",
    "A new commit must not reuse old results",
  );

  const cached = commitCache(store, second.base);
  assert.throws(() =>
    cached("failing", () => {
      throw Error("git timed out");
    }),
  );
  assert.equal(
    cached("failing", () => "retried"),
    "retried",
  );
});

test("preloaded pages and the Factory draft open before any read finishes", async (t) => {
  const calls: { action: string; option: any }[] = [];
  let held: (() => void)[] | null = null;
  let generation = 1,
    active = "rev";
  const shared = () => ({
    projectId: "p",
    root: "/p",
    generation,
    activeRevision: active,
  });
  const respond = (action: string, option: any) => {
    if (action === "pages")
      return {
        ...shared(),
        ...(option.improve && { improve: { from: "pages" }, changes: [] }),
        ...(option.history && { history: { from: "pages" } }),
        ...(option.quality && { quality: { from: "pages" } }),
        ...(option.detail && { detail: { runId: option.detail, version: 4 } }),
        details: (option.details ?? []).map((runId: string) => ({
          runId,
          version: 3,
        })),
        ...(option.draft && {
          draft: {
            projectId: "p",
            source: option.draft,
            token: null,
            files: [{ path: "factory.yaml", content: "name: " + option.draft }],
            edits: [],
          },
        }),
      };
    return {
      ...shared(),
      runs: [{ runId: "done", version: 3, state: "accepted" }],
      changes: [],
      revisions: [{ digest: active }],
      repository: { source: active },
      factoryDraft: null,
      base: "base",
      refreshed: new Date().toISOString(),
      graph: {
        revision: active,
        ready: true,
        stages: [{ name: "build", promptSource: "factory.yaml" }],
      },
      ...(action === "improve" && { improve: { from: "full" } }),
    };
  };
  const host = {
    async exec(_node: string, argv: string[]) {
      const action = argv[2]!;
      const option = action === "pages" ? JSON.parse(argv[3]!) : argv[3];
      calls.push({ action, option });
      if (held) await new Promise<void>((resolve) => held!.push(resolve));
      return {
        code: 0,
        stdout: JSON.stringify({ ok: true, result: respond(action, option) }),
      };
    },
  };
  Object.assign(globalThis, { __pages: host });
  const modules: Record<string, string> = {
    "gpui-kit":
      "export const svg=()=>{},div=svg,image=svg;export class View{};",
    "gpui-base": `const field={new:({value=""}={})=>({value:()=>value,set_value:v=>value=v,focus(){},on(){},set_auto_grow(){},set_diagnostics(){}})};
      export {field as InputState,field as TextareaState,field as EditorState};
      export const Scrollbar={},ScrollHandle={new:()=>({scroll_to_item(){}})},Button={},Popover={},Textarea={},Input={},Editor={},TextView={},v_flex=()=>{},h_flex=()=>{};`,
    herdr: `export const settings=()=>({dark:true}),appHome=()=>"/home",exec=globalThis.__pages.exec,writeTextFile=async()=>{},props=()=>null,shared=()=>null,setShared=()=>{},pickFolder=()=>null,checking=()=>false,spaces=()=>[{active:true,id:"p",folder:"/p",tabs:[]}],focused=()=>null,panes=()=>[],theme=()=>({}),run=()=>{},terminals=()=>[];`,
  };
  const hooks = registerHooks({
    resolve(spec, ctx, next) {
      const source =
        spec === "./config.js"
          ? 'export const node="node",cli="cli"'
          : modules[spec];
      return source === undefined
        ? next(spec, ctx)
        : {
            shortCircuit: true,
            url: "data:text/javascript," + encodeURIComponent(source),
          };
    },
  });
  t.after(() => {
    hooks.deregister();
    Reflect.deleteProperty(globalThis, "__pages");
  });
  const { default: Panel } = await import(
    new URL("../../mod/main.js", import.meta.url).href
  );
  const jobs: Promise<void>[] = [];
  let tick = () => {};
  const cx = {
    spawn: (job: (c: unknown) => Promise<void>) => jobs.push(job(cx)),
    focus_handle: () => ({ focus() {} }),
    bind_keys() {},
    notify() {},
    timer: {
      every(ms: number, run: (c: unknown) => void) {
        if (ms === 500) tick = () => run(cx);
      },
    },
  };
  const settle = async () => {
    while (jobs.length) await jobs.shift();
  };
  const release = async () => {
    const waiting = held!;
    held = null;
    for (const go of waiting) go();
    await settle();
  };
  const view = new Panel();
  view.init(null, cx);
  await settle();
  assert.equal(calls.filter((c) => c.action === "pages").length, 1);
  assert.deepEqual(Object.keys(calls.at(-1)!.option).sort(), [
    "details",
    "draft",
    "history",
    "improve",
    "quality",
  ]);

  held = [];
  view.navigate(cx, "Improve");
  assert.deepEqual(view.state.data.improve, { from: "pages" });
  view.navigate(cx, "Quality");
  assert.deepEqual(view.state.data.quality, { from: "pages" });
  view.navigate(cx, "Revisions");
  assert.deepEqual(view.state.data.history, { from: "pages" });
  view.navigate(cx, "Runs", "done");
  assert.equal(view.state.data.detail.runId, "done");
  await release();
  assert.equal(view.state.data.detail.version, 4);
  assert.ok(
    calls.slice(-4).every((c) => c.action === "pages"),
    "Opening these pages needs no full snapshot",
  );
  assert.equal(view.state.data.runs.length, 1);

  view.reload(cx);
  await settle();
  assert.equal(
    calls.findLast((c) => c.action !== "pages")?.action,
    "snapshot",
    "A manual refresh reads everything",
  );

  held = [];
  view.navigate(cx, "Blueprint");
  assert.equal(view.state.editing, true, "Factory opens on the first frame");
  assert.equal(view.factoryEdit.source, "rev");
  assert.equal(view.state.loading, false);
  active = "next";
  generation = 2;
  await release();
  assert.equal(view.state.data.activeRevision, "next");
  assert.notEqual(
    view.factoryEdit?.source,
    "rev",
    "An unedited view of a replaced factory reopens",
  );

  view.navigate(cx, "Work");
  await settle();
  view.lastRead = 0;
  calls.length = 0;
  tick();
  await settle();
  assert.equal(calls[0]!.action, "snapshot", "Polling still reads everything");
});
