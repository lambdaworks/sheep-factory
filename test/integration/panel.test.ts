import { git } from "../../src/delivery/git.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { seed } from "../../src/delivery/demo.ts";
import { importFactory } from "../../src/factory/revisions.ts";
import { resolveFactory } from "../../src/factory/resolve.ts";
import { Store } from "../../src/storage/store.ts";
import { localCore } from "../support/core.ts";
import { panelCommand } from "../../src/panel/bridge.ts";

const model = await import(new URL("../../mod/model.js", import.meta.url).href);

test("space binding excludes inactive tabs, empty folders and remote projects", () => {
  const active = {
    id: "s1",
    active: true,
    folder: "/local",
    tabs: [{ id: "t1", active: true }],
  };
  const focus = { space: "s2", tab: "t2", cwd: "/other" };
  const first = model.context([active], focus, []);
  assert.equal(first.cwd, "/local");
  assert.equal(model.context([{ ...active, folder: "" }], focus, []).cwd, "");
  assert.equal(
    model.context([{ ...active, machine: "work" }], focus, []).cwd,
    "",
  );
  assert.notEqual(
    first.key,
    model.context([{ ...active, id: "s2" }], focus, []).key,
  );
});
test("inbox orders inspection before older gates, terminal links verify the execution", () => {
  const runs = ["await_owner", "accepted", "inspection", "await_owner"].map(
    (state, i) => ({ state, updated: String(4 - i) }),
  );
  assert.deepEqual(model.inbox(runs), [runs[2], runs[3], runs[0]]);
  const event = { terminal: "t1", executionId: "worker" };
  assert.ok(!model.terminalFor(event, []));
  assert.ok(
    !model.terminalFor(event, [
      { address: "t1", labels: { "factory.execution": "old" } },
    ]),
  );
  assert.ok(
    model.terminalFor(event, [
      { address: "t1", labels: { "factory.execution": "worker" } },
    ]),
  );
  const name = "folder/" + "a".repeat(220) + ".test.mjs";
  const chunks = model.chunkLines(name, 32);
  assert.equal(chunks.join(""), name);
  assert.ok(chunks.every((part: string) => part.length <= 32));
});
test("panel binds an imported revision only in the confirmed project and preserves source errors", (t) => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "hf-bind-"))),
    cwd = process.cwd();
  const project = join(dir, "checkout"),
    home = join(dir, "data");
  seed(project);
  const source = resolveFactory("examples/reminders");
  process.chdir(project);
  t.after(() => {
    process.chdir(cwd);
    rmSync(dir, { recursive: true, force: true });
  });
  const store = new Store(home);
  const imported = importFactory(store, source);
  store.close();
  const { core } = localCore();
  const snapshot = () => panelCommand(home, core, "snapshot").result;
  const send = (values: object) => {
    const { token, path } = panelCommand(home, core, "prepare").result;
    writeFileSync(path, JSON.stringify(values));
    return panelCommand(home, core, "send", token);
  };
  const first = snapshot();
  const sourceView = panelCommand(
    home,
    core,
    "source",
    imported.revision + "-0",
  ).result;
  assert.equal(sourceView.projectId, first.projectId);
  assert.ok(sourceView.content);
  const invalid = send({
    version: 1,
    projectId: first.projectId,
    command: "import",
    directory: project,
    requestId: "bad",
  });
  assert.equal(invalid.ok, false);
  assert.match(invalid.error!.message, /factory.yaml/);
  assert.equal(first.activeRevision, null);
  assert.equal(first.graph.stages.length, 3);
  const bind = {
    command: "bind",
    requestId: "select",
    version: 1,
    projectId: first.projectId,
    revision: imported.revision,
  };
  assert.equal(send({ ...bind, projectId: "other" }).error?.code, "forbidden");
  assert.equal(send({ ...bind, actor: "admin" }).error?.code, "invalid");
  assert.ok(send(bind).ok);
  assert.equal(send(bind).result.generation, 1);
  assert.equal(snapshot().activeRevision, imported.revision);
  rmSync(join(home, "objects", imported.revision));
  assert.match(snapshot().diagnostic, /missing/);
});

// Exercise the actual view controller with delayed Desktop calls. Native
// rendering and Core dispatch have separate machine-level suites.
test("pending clicks, stale responses, reconnect and a space switch preserve the intended run", async (t) => {
  let folder = "/first",
    disconnected = false,
    posted = 0;
  let setupMode = false;
  let pendingRequest: Record<string, unknown> = {};
  const calls: string[] = [];
  const host = {
    context: () => folder,
    write: async (_path: string, payload: string) => {
      pendingRequest = JSON.parse(payload);
    },
    async exec(_cmd: string, argv: string[], options: { cwd: string }) {
      calls.push(options.cwd);
      if (disconnected) throw Error("offline");
      const action = argv[2];
      let result: object = {
        projectId: options.cwd,
        runs: [],
        activeRevision: setupMode ? null : "rev",
        root: options.cwd,
        revisions: [],
        base: "base",
        refreshed: "now",
      };
      if (action === "prepare") result = { path: "request", token: "test" };
      if (action === "send") {
        posted++;
        if (setupMode)
          return {
            code: 0,
            stdout: JSON.stringify({
              ok: true,
              requestId: pendingRequest.requestId,
              result: { revision: "saved" },
            }),
          };
        return {
          code: 0,
          stdout: JSON.stringify({
            ok: false,
            error: { code: "stale", message: "Gate changed" },
          }),
        };
      }
      return { code: 0, stdout: JSON.stringify({ ok: true, result }) };
    },
  };
  const modules: Record<string, string> = {
    "gpui-kit": "export class View{};export const div=()=>{};",
    "gpui-base": `const field={new:({value=""})=>({value:()=>value,set_value:v=>value=v,focus:()=>{}})};
   export {field as InputState,field as TextareaState,field as EditorState};
   export const Button={},Textarea={},Input={},Editor={},v_flex=()=>{},h_flex=()=>{};`,
    herdr: `const host=globalThis.__factoryTest; export const pickFolder=()=>"/folder",exec=host.exec,writeTextFile=host.write,checking=()=>false,spaces=()=>[{active:true,id:host.context(),folder:host.context(),tabs:[]}],focused=()=>null,panes=()=>[],theme=()=>{},run=()=>{},terminals=()=>[];`,
  };
  Object.assign(globalThis, { __factoryTest: host });
  const hooks = registerHooks({
    resolve(spec, ctx, next) {
      if (Object.hasOwn(modules, spec))
        return {
          shortCircuit: true,
          url: "data:text/javascript," + encodeURIComponent(modules[spec]!),
        };
      return next(spec, ctx);
    },
  });
  t.after(() => {
    hooks.deregister();
    Reflect.deleteProperty(globalThis, "__factoryTest");
  });
  const { default: Panel } = await import(
    new URL("../../mod/main.js", import.meta.url).href
  );
  const view = new Panel();
  const jobs: Promise<void>[] = [];
  const cx = {
    spawn: (job: (ctx: unknown) => Promise<void>) => jobs.push(job(cx)),
    focus_handle: () => ({}),
    notify() {},
    stop_propagation() {},
    timer: { every() {} },
  };
  const settle = async () => {
    while (jobs.length) await jobs.shift();
  };
  view.init(null, cx);
  await settle();
  view.state.confirmed = true;
  let focus = false;
  view.rowFocus.set("recent", {
    focus: () => {
      focus = true;
    },
  });
  view.state.selected = "recent";
  view.keyboard(cx, "cmd-[");
  await settle();
  assert.equal(view.state.selected, null);
  assert.ok(focus);
  view.navigate(cx, "New run");
  await settle();
  view.draft.task.set_value("Preserve this task");
  view.launch(cx);
  assert.equal(view.draft.task.value(), "Preserve this task");
  assert.equal(posted, 0);
  const input = { command: "cancel", expectedVersion: 1, runId: "retry" };
  view.submit(cx, input);
  view.submit(cx, input);
  await settle();
  assert.equal(posted, 1);
  assert.match(view.state.notice, /Gate changed/);
  disconnected = true;
  view.refresh(cx);
  await settle();
  assert.equal(view.state.online, false);
  assert.equal(view.state.data.refreshed, "now");
  view.submit(cx, input);
  assert.equal(posted, 1);
  disconnected = false;
  view.keyboard(cx, "cmd-r");
  await settle();
  assert.equal(view.state.online, true);
  view.submit(cx, input);
  folder = "/second";
  view.sync(cx);
  await settle();
  assert.equal(posted, 2);
  assert.equal(calls.at(-1), "/first");
  assert.equal(view.state.data.projectId, "/second");
  assert.equal(view.state.confirmed, false);
  assert.equal(view.state.notice, "");
  setupMode = true;
  view.state.confirmed = true;
  view.navigate(cx, "Improve");
  await settle();
  view.setup(cx, "demo");
  assert.equal(view.state.setup, "demo");
  assert.equal(posted, 2);
  view.setup(cx, "create");
  assert.equal(view.starter.name.value(), "second");
  view.starter.threshold.set_value("9.2");
  view.createFactory(cx);
  await settle();
  assert.equal(pendingRequest.command, "createFactory");
  assert.equal(pendingRequest.shadowThreshold, 9.2);
  assert.equal(view.state.page, "Blueprint");
  assert.equal(view.state.revision, "saved");
  assert.equal(view.state.data.activeRevision, null);
  view.navigate(cx, "Improve");
  await settle();
  view.chooseFactory(cx);
  await settle();
  assert.equal(pendingRequest.command, "import");
  assert.equal(pendingRequest.directory, "/folder");
  assert.equal(view.state.page, "Blueprint");
  assert.equal(posted, 4);
});

test("setup creates an editable local factory, requires explicit binding and preserves the checkout", (t) => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "hf-setup-"))),
    cwd = process.cwd();
  const project = join(dir, "service with spaces"),
    home = join(dir, "data");
  seed(project);
  process.chdir(project);
  t.after(() => {
    process.chdir(cwd);
    rmSync(dir, { recursive: true, force: true });
  });
  const { core } = localCore();
  const snapshot = () => panelCommand(home, core, "improve").result;
  const first = snapshot();
  assert.equal(first.activeRevision, null);
  assert.equal(first.improve.examples.length, 2);
  const input = {
    command: "createFactory",
    requestId: "setup",
    projectId: first.projectId,
    version: 1,
    name: "My project: tests",
    model: "gpt-5",
    maxAttempts: 4,
    shadowThreshold: 8.5,
  };
  const send = (data: object) => {
    const { token, path } = panelCommand(home, core, "prepare").result;
    writeFileSync(path, JSON.stringify(data));
    return panelCommand(home, core, "send", token);
  };
  for (const changes of [
    { name: "  " },
    { model: "--help" },
    { maxAttempts: 0 },
    { shadowThreshold: 11 },
    { shadowThreshold: null },
    { projectId: "other" },
    { directory: project },
  ]) {
    assert.equal(send({ ...input, ...changes }).ok, false);
  }
  assert.equal(snapshot().revisions.length, 0);
  const created = send(input);
  assert.ok(created.ok, JSON.stringify(created));
  const { directory, revision } = created.result;
  assert.ok(directory.startsWith(home + "/"));
  const resolved = resolveFactory(directory);
  assert.equal(resolved.revision, revision);
  assert.equal(resolved.manifest.repository.name, "service with spaces");
  assert.equal(resolved.manifest.name, "My project: tests");
  assert.equal(resolved.manifest.settings.shadowThreshold, 8.5);
  assert.equal(resolved.manifest.settings.maxAttempts, 4);
  assert.equal(resolved.manifest.scorer?.model, "herdr-checks-v1");
  assert.equal(JSON.stringify(resolved.manifest).includes("reminder"), false);
  assert.deepEqual(send(input), created);
  assert.equal(send({ ...input, name: "different" }).error?.code, "conflict");
  const preview = snapshot();
  assert.equal(preview.revisions.length, 1);
  assert.equal(preview.activeRevision, null);
  assert.equal(preview.graph.source, directory);
  assert.equal(preview.graph.ready, true);
  assert.equal(preview.graph.stages.length, 3);
  assert.equal(preview.runs.length, 0);
  assert.equal(
    send({
      command: "bind",
      revision,
      version: 1,
      requestId: "confirm",
      projectId: first.projectId,
    }).result.generation,
    1,
  );
  assert.equal(send({ ...input, requestId: "late" }).error?.code, "stale");
  assert.equal(snapshot().activeRevision, revision);
  assert.equal(git(project, "status", "--porcelain"), "");
});
