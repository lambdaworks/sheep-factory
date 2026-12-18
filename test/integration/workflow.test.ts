import { test } from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { join } from "node:path";
import { workspace } from "../support/checkout.ts";
import { seed } from "../../src/delivery/demo.ts";
import { reviewFactory } from "../../src/activation/manual.ts";
import { active, importFactory } from "../../src/factory/revisions.ts";
import { resolveFactory } from "../../src/factory/resolve.ts";
import { visualFactory } from "../../src/factory/visual.ts";
import { autosave, openEditor } from "../../src/factory/autosave.ts";

// Capture native button handlers without needing a running desktop.
test("the workflow inspector previews creation, shares settings, scopes skills and cancels without edits", async (t) => {
  const { root, open } = workspace(t);
  const project = join(root, "project");
  seed(project);
  const factory = resolveFactory("examples/reminders");
  const store = open(project);
  const { revision } = importFactory(store, factory, false);
  const actions = new Map<string, (event: object, context: object) => void>();
  const labels = new Set<string>();
  const scrollers = new Set<string>();
  // GPUI consumes a child as soon as it is attached to its parent.
  const consumed = new WeakSet<object>();
  const element = (id: string) => {
    const el: object = new Proxy(
      {},
      {
        get: (_, key) => (arg: unknown) => {
          assert.ok(
            !consumed.has(el),
            "Modified an attached " + String(id ?? "element"),
          );
          if (
            ["child", "content", "trigger"].includes(String(key)) &&
            arg &&
            typeof arg === "object"
          ) {
            assert.ok(!consumed.has(arg), "Attached the same child twice");
            consumed.add(arg);
          }
          if (key === "id") id = String(arg);
          if (key === "overflow_y_scrollbar") scrollers.add(id);
          if (key === "on_open_change" && id === "worker-menu")
            actions.set("worker-picker", (_, cx) =>
              (arg as (open: boolean, cx: object) => void)(
                !view.factoryEdit.visual.menu,
                cx,
              ),
            );
          if (key === "child" && typeof arg === "string") labels.add(arg);
          if (key === "on_click")
            actions.set(id, arg as (event: object, context: object) => void);
          return el;
        },
      },
    );
    return el;
  };
  Object.assign(globalThis, {
    workflowElement: element,
    workflowSave: (req: Record<string, unknown>) => autosave(store, req),
  });
  const modules: Record<string, string> = {
    "gpui-kit":
      "export const svg=path=>globalThis.workflowElement?.(path);export const div=globalThis.workflowElement;",
    "gpui-base": `const field={new:({value=""})=>({value:()=>value,set_value:v=>value=v,on:()=>{}})};
 export {field as InputState,field as TextareaState,field as EditorState};
 const widget={new:globalThis.workflowElement};
 export {widget as Editor,widget as Button,widget as Input,widget as Textarea,widget as Popover};
 export const TextView={},v_flex=globalThis.workflowElement,h_flex=globalThis.workflowElement;`,
    herdr:
      "export const run=null,terminals=null, theme=()=>({blocked:'#cc4455',ansi2:'#99cc88',ansi4:'#88ccff',ansi1:'#dd8888',accent:'#88bbff',ansi3:'#ffcc88',done:'#88ee99'});",
    "../bridge.js":
      "export const send=async(_,request)=>globalThis.workflowSave(request);",
  };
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
    Reflect.deleteProperty(globalThis, "workflowElement");
    Reflect.deleteProperty(globalThis, "workflowSave");
  });
  const { visualState, visualChanges } = await import(
    new URL("../../mod/views/visual-editor.js", import.meta.url).href
  );
  const { renderPanel } = await import(
    new URL("../../mod/ui.js", import.meta.url).href
  );
  const data = openEditor(store, { source: revision });
  const { editorAction, editorReply } = await import(
    new URL("../../mod/views/factory-editor.js", import.meta.url).href
  );
  const { saveKey, draftInput } = await import(
    new URL("../../mod/views/draft-save.js", import.meta.url).href
  );
  const jobs: Promise<void>[] = [];
  const cx = {
    timer: { every: () => ({}) },
    notify() {},
    spawn(fn: (arg: object) => Promise<void>) {
      jobs.push(fn(cx));
    },
  };
  const draft = {
    source: revision,
    token: null,
    files: data.files.map((f: { content: string }) => ({
      ...f,
      current: f.content,
    })),
    visual: visualState({}, data.form, 1),
    savedKey: "",
    failure: "",
  };
  draft.savedKey = saveKey(draft);
  const view = {
    narrow: false,
    state: {
      pending: false,
      online: true,
      editing: true,
      page: "Blueprint",
      location: { cwd: project },
      factoryReview: null,
      data: {
        projectId: store.projectId,
        root: project,
        runs: [],
        changes: [],
        activeRevision: null as string | null,
        generation: 0,
        graph: { revision, ready: true, stages: data.form!.stages },
      },
      nextEditorAction: "",
    },
    back() {
      this.state.factoryReview = null;
    },
    factoryEdit: draft,
    sync: () => false,
    factoryAction(_: object, action: string, workflow: object) {
      editorAction(this, cx, action, workflow);
    },
    submit(_: object, request: Record<string, unknown>) {
      if (request.command === "reviewFactory") {
        const review = reviewFactory(store, request);
        assert.ok("changes" in review);
        editorReply(this, cx, request, review);
        return;
      }
      const result = visualFactory(store, request);
      assert.ok(result.form, result.diagnostic?.message);
      editorReply(this, cx, request, result);
      assert.equal(this.state.nextEditorAction, "save");
      this.state.nextEditorAction = "";
      editorAction(this, cx, "save");
    },
  };
  function render() {
    actions.clear();
    labels.clear();
    scrollers.clear();
    renderPanel(view, cx);
  }
  async function click(id: string) {
    render();
    assert.ok(
      actions.has(id),
      id + " missing from " + [...actions.keys()].join(", "),
    );
    actions.get(id)!({}, cx);
    while (jobs.length) await jobs.shift();
    assert.ok(!draft.failure, draft.failure);
  }
  const editor = () => view.factoryEdit.visual;
  render();
  assert.ok(
    labels.has("Basics") && labels.has("Workflow") && labels.has("Review"),
  );
  assert.ok(!actions.has("tab-Factory"));
  await click("back-basics");
  render();
  assert.ok(labels.has("Set up your factory"));
  await click("create-and-review");
  await click("workflow-rework");
  render();
  assert.ok(labels.has("When you request changes"));
  await click("visual-tab-1");
  await click("draft-review");
  render();
  assert.ok(actions.has("use-factory") && labels.has("Review your factory"));
  assert.equal(active(store).activeRevision, null);
  await click("exit-draft");
  await click("add-stage-1");
  editor().preview.name.set_value("Verify");
  editor().preview.body.set_value("Report missing tests.");
  await click("cancel-preview");
  assert.deepEqual(visualChanges(editor()), { changes: {}, skills: [] });
  await click("add-stage-1");
  editor().preview.name.set_value("Verify");
  editor().preview.body.set_value("Report missing tests.");
  await click("apply-preview");
  assert.equal(editor().form.stages[2].name, "verify");
  assert.ok(draft.token);
  await click("show-yaml-diff");
  render();
  assert.ok(actions.has("edit-generated"));
  assert.deepEqual([...scrollers], ["factory-source-files", "workflow-diff"]);
  assert.equal(view.state.factoryReview, null);
  assert.equal(editor().pane, "changes");
  await click("undo-stage");
  assert.deepEqual(draftInput(draft).edits, []);
  assert.equal(draft.token, null);
  await click("add-stage-1");
  editor().preview.name.set_value("Verify");
  editor().preview.body.set_value("Report missing tests.");
  await click("apply-preview");
  await click("draft-review");
  render();
  assert.ok(labels.has("Changes to the starter"));
  assert.equal(active(store).activeRevision, null);
  await click("edit-basics");
  await click("create-and-review");
  assert.equal(editor().form.stages[2].name, "verify");
  await click("edit-worker");
  editor().inputs["0.instructions"].set_value("Inspect evidence.");
  await click("worker-skills");
  await click("visual-skill-0override");
  await click("cancel-override");
  assert.deepEqual(visualChanges(editor()).skills, []);
  await click("visual-skill-0override");
  editor().preview.body.set_value("Look for retry evidence.");
  await click("save-override");
  assert.equal(visualChanges(editor()).skills[0].worker, "foreman");
  await click("shared-skills");
  await click("back-skills");
  await click("back-stage");
  view.narrow = true;
  await click("worker-picker");
  await click("new-worker");
  editor().preview.name.set_value("Verifier");
  editor().preview.body.set_value("Read the results.");
  await click("apply-preview");
  assert.equal(editor().form.stages[2].worker, "verifier");
  assert.equal(editor().form.values["0.instructions"], "Inspect evidence.");
  assert.equal(editor().form.values["2.prompt"], "Report missing tests.");
  await click("worker-picker");
  await click("assign-foreman");
  assert.equal(editor().form.values["2.instructions"], "Inspect evidence.");
  await click("remove-stage");
  assert.equal(editor().form.stages.length, 3);
  view.state.data.activeRevision = revision;
  view.narrow = false;
  await click("visual-tab-1");
  render();
  assert.ok(
    labels.has("Worker instructions") && labels.has("Model & thinking"),
  );
  assert.ok(
    actions.has("workflow-defaults") && actions.has("workflow-nav-Revisions"),
  );
  assert.ok(!actions.has("back-basics"));
  // Scrolling past both problems must leave the problem link and heading usable.
  const yaml = draft.files.find(
    (file: { path: string }) => file.path === "factory.yaml",
  );
  let invalid = yaml.content
    .replace("maxAttempts: 3", "maxAttempts: 0")
    .replace("shadowThreshold: 8.8", "shadowThreshold: 12");
  let selection = "";
  Object.assign(yaml, {
    editor: {
      value: () => invalid,
      set_selected_range: ({ start, end }: { start: number; end: number }) => {
        selection = invalid.slice(start, end).trim();
      },
      focus() {},
    },
    cursorLine: invalid.split("\n").length,
  });
  Object.assign(draft, { visual: null, file: yaml, form: editor().form });
  render();
  assert.deepEqual([...scrollers], ["factory-source-files"]);
  assert.ok(labels.has("2 errors") && labels.has("1 of 2"));
  assert.ok(
    [...labels].some((label) => label.includes("Use a positive integer.")),
  );
  await click("jump-to-error");
  assert.equal(selection, "maxAttempts: 0");
  await click("problem-next");
  assert.equal(selection, "shadowThreshold: 12");
  render();
  assert.ok(labels.has("2 of 2"));
  await click("problem-previous");
  assert.equal(selection, "maxAttempts: 0");
  await click("problem-open");
  assert.equal(selection, "maxAttempts: 0");
  const marks = () =>
    [...actions.keys()].filter((id) => id.startsWith("problem-mark-"));
  assert.equal(marks().length, 2);
  await click(marks()[1]!);
  assert.equal(selection, "shadowThreshold: 12");
  invalid = yaml.content.replace(
    "    implement:\n",
    "    consider:\n      worker: foreman\n    implement:\n",
  );
  const line = invalid
    .slice(0, invalid.indexOf("    consider:"))
    .split("\n").length;
  render();
  assert.deepEqual(marks(), ["problem-mark-" + line]);
  assert.ok(labels.has(line + "  consider:") && labels.has('Add "prompt".'));
  await click(marks()[0]!);
  assert.equal(selection, "consider:");
  await click("problem-next");
  render();
  assert.ok(labels.has('Add "to".') && labels.has("2 of 2"));
  assert.equal(selection, "consider:");
  assert.equal(yaml.editor.value(), invalid);
  invalid = yaml.content;
  render();
  assert.deepEqual(marks(), []);
  assert.ok(!actions.has("problem-open"));
  Object.assign(view.state, { page: "Work", editing: false, justBound: true });
  render();
  assert.ok(labels.has("Ready for your first run"));
  assert.ok(actions.has("first-run") && actions.has("section-Schedules"));
});
