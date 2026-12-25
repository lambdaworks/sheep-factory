import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { test } from "node:test";

test("a remote review reply cannot fill another project, and an outage disables decisions", async (t) => {
  let folder = "/first";
  let request: Record<string, unknown> = {};
  let answer: ((reply: object) => void) | undefined;
  const sent: string[] = [];
  const runner = {
    name: "studio",
    projectId: "remote",
    snapshot: {
      identity: "original",
      machine: "studio",
      capabilities: ["start", "detail", "decide"],
    },
  };
  const host = {
    context: () => folder,
    write: async (_path: string, payload: string) => {
      request = JSON.parse(payload);
    },
    async exec(_cmd: string, argv: string[], { cwd }: { cwd: string }) {
      const action = argv[2];
      const reply = (value: object) => ({
        code: 0,
        stdout: JSON.stringify(value),
      });
      if (action === "prepare")
        return reply({ ok: true, result: { path: "request", token: "test" } });
      if (action === "send") {
        const { requestId, command } = request;
        sent.push(String(command));
        return new Promise((resolve) => {
          answer = (value) => resolve(reply({ requestId, ...value }));
        });
      }
      return reply({
        ok: true,
        result: {
          projectId: cwd,
          root: cwd,
          activeRevision: "rev",
          generation: 1,
          base: "base",
          refreshed: "now",
          runs: [],
          changes: [],
          revisions: [],
          scheduleCounts: { total: 0, enabled: 0 },
          remoteRunners: [runner],
          remoteQueue: [],
        },
      });
    },
  };
  const modules: Record<string, string> = {
    "gpui-kit":
      "export const svg=()=>{},image=svg;export class View{};export const div=()=>{};",
    "gpui-base": `const field={new:({value=""})=>({value:()=>value,set_value:v=>value=v,set_auto_grow(min,max){this.rows=[min,max]},focus:()=>{},on:()=>{}})};
      export {field as InputState,field as TextareaState,field as EditorState};
    export const Scrollbar={};
    export const ScrollHandle={new:()=>({scroll_to_item(index){this.index=index}})};
      export const Button={},Popover={},Textarea={},Input={},Editor={},TextView={},v_flex=()=>{},h_flex=()=>{};`,
    herdr: `const host=globalThis.__factoryTest;export const settings=()=>({dark:true}),appHome=()=>"/home",props=()=>null,shared=()=>null,setShared=()=>{},pickFolder=()=>"/folder",exec=host.exec,writeTextFile=host.write,checking=()=>false,spaces=()=>[{active:true,id:host.context(),folder:host.context(),tabs:[]}],focused=()=>null,panes=()=>[],theme=()=>{},run=()=>{},terminals=()=>[];`,
  };
  Object.assign(globalThis, { __factoryTest: host });
  const hooks = registerHooks({
    resolve(spec, ctx, next) {
      if (spec === "./config.js" && ctx.parentURL?.endsWith("/mod/bridge.js"))
        return {
          shortCircuit: true,
          url: 'data:text/javascript,export const node="/fixture/node", cli="/fixture/cli.ts";',
        };
      return Object.hasOwn(modules, spec)
        ? {
            shortCircuit: true,
            url: "data:text/javascript," + encodeURIComponent(modules[spec]!),
          }
        : next(spec, ctx);
    },
  });
  t.after(() => {
    hooks.deregister();
    Reflect.deleteProperty(globalThis, "__factoryTest");
  });
  const { default: Panel } = await import(
    new URL("../../mod/main.js", import.meta.url).href
  );
  const jobs: Promise<void>[] = [];
  const cx = {
    spawn: (job: (context: unknown) => Promise<void>) => jobs.push(job(cx)),
    focus_handle: () => ({ focus() {} }),
    bind_keys: (bindings: unknown[]) => bindings.length,
    notify() {},
    stop_propagation() {},
    timer: { every() {} },
  };
  const settle = async () => {
    while (jobs.length) await jobs.shift();
  };
  const pending = async () => {
    for (let i = 0; i < 50 && !answer; i++) await new Promise(setImmediate);
    const release = answer!;
    answer = undefined;
    return release;
  };
  const view = new Panel();
  view.init(null, cx);
  await settle();
  assert.equal(view.state.data.root, "/first");

  view.remoteRun(cx, runner, "example");
  const late = await pending();
  folder = "/second";
  view.sync(cx);
  late({ ok: true, result: { runId: "example", state: "await_owner" } });
  await settle();
  assert.equal(view.state.data.root, "/second");
  assert.ok(!view.state.remoteDetail);

  view.remoteRun(cx, runner, "example");
  (await pending())({
    ok: true,
    result: { runId: "example", state: "await_owner", version: 4 },
  });
  await settle();
  assert.equal(view.state.remoteDetail.run.version, 4);
  assert.equal(view.state.remoteDetail.stale, false);
  view.remoteAction(cx, "detail", { runId: "example" });
  (await pending())({
    ok: false,
    error: { code: "unavailable", message: "Destination unavailable." },
  });
  await settle();
  assert.equal(view.state.remoteDetail.stale, true);
  assert.equal(view.state.remoteDetail.run.version, 4);
  assert.deepEqual(sent, ["remoteAction", "remoteAction", "remoteAction"]);
});
