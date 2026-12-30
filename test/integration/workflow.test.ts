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
import { prepareDraft } from "../../src/factory/editor.ts";
import { autosave, openEditor } from "../../src/factory/autosave.ts";

// Capture native button handlers without needing a running desktop.
test("the workflow inspector previews creation, shares settings, scopes skills and cancels without edits", async (t) => {
  const { root, open } = workspace(t);
  const project = join(root, "project");
  seed(project, { factory: true });
  const factory = resolveFactory(join(project, ".factory"));
  const store = open(project);
  const { revision } = importFactory(store, factory, false);
  const actions = new Map<string, (event: object, context: object) => void>();
  type Gesture = (event: object | boolean, context: object) => void;
  const gestures = new Map<string, Gesture>();
  const labels = new Set<string>();
  const tooltips = new Set<string>();
  const icons = new Set<string>();
  const disabled = new Set<string>();
  const borders = new Map<object, unknown>();
  const ids = new Set<string>();
  const scrollers = new Set<string>();
  // GPUI consumes a child as soon as it is attached to its parent.
  const consumed = new WeakSet<object>();
  const element = (id: string) => {
    if (typeof id === "string" && id.endsWith(".svg")) icons.add(id);
    const el: object = new Proxy(
      {},
      {
        get: (_, key) => (arg: unknown, handler?: Gesture) => {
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
          if (key === "id") {
            id = String(arg);
            ids.add(id);
          }
          if (key === "disabled" && arg) disabled.add(id);
          if (key === "border_color" && typeof id === "object")
            borders.set(id, arg);
          if (key === "overflow_y_scrollbar" || key === "overflow_y_scroll")
            scrollers.add(id);
          if (
            key === "on_open_change" &&
            (id === "model-picker" || id?.endsWith("-popover"))
          )
            actions.set(id, (_, cx) =>
              (arg as (open: boolean, cx: object) => void)(true, cx),
            );
          if (key === "on_open_change" && id === "worker-menu")
            actions.set("worker-picker", (_, cx) =>
              (arg as (open: boolean, cx: object) => void)(
                !view.factoryEdit.visual.menu,
                cx,
              ),
            );
          if (key === "child" && typeof arg === "string") labels.add(arg);
          if (key === "tooltip" && typeof arg === "string") tooltips.add(arg);
          if (
            typeof id === "string" &&
            [
              "on_size_change",
              "on_scroll_wheel",
              "on_mouse_down",
              "on_window_mouse_move",
              "on_window_mouse_up",
              "on_hover",
            ].includes(String(key))
          )
            gestures.set(id + "-" + String(key), handler ?? (arg as Gesture));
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
      "export const svg=path=>globalThis.workflowElement?.(path);export const div=globalThis.workflowElement,image=div;",
    "gpui-base": `const field={new:({value="",placeholder})=>{
      const handlers={};
      return {placeholder,value:()=>value,set_value:v=>value=v,on:(event,fn)=>handlers[event]=fn,
        type:(v,cx)=>{value=v;handlers.change?.({},cx)},
        selected_range:()=>({start:0,end:0}),set_selected_range:()=>{},
        focus:()=>handlers.focus?.({}, {notify(){}}),blur:()=>handlers.blur?.({}, {notify(){}})};
    }};
 export {field as InputState,field as TextareaState,field as EditorState};
    export const Scrollbar={vertical:globalThis.workflowElement};
    export const ScrollHandle={new:()=>({scroll_to_item(index){this.index=index}})};
 const widget={new:globalThis.workflowElement};
 export {widget as Editor,widget as Button,widget as Input,widget as Textarea,widget as Popover};
 export const TextView={},v_flex=globalThis.workflowElement,h_flex=globalThis.workflowElement;`,
    herdr:
      "export const run=null,settings=()=>({dark:true}),terminals=null, theme=()=>({blocked:'#cc4455',ansi2:'#99cc88',ansi4:'#88ccff',ansi1:'#dd8888',accent:'#88bbff',ansi3:'#ffcc88',done:'#88ee99'});",
    "../bridge.js":
      "export const readHarnesses=async()=>({codex:{status:'Ready'}}),send=async(_,request)=>globalThis.workflowSave(request);",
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
  const {
    editorAction,
    editorReply,
    openEditor: openView,
  } = await import(
    new URL("../../mod/views/factory-editor.js", import.meta.url).href
  );
  const { saveKey, draftInput } = await import(
    new URL("../../mod/views/draft-save.js", import.meta.url).href
  );
  const jobs: Promise<void>[] = [];
  let validations = 0;
  let hold = false;
  let held: (() => void) | null = null;
  let pollCursor: (context: object) => void;
  const cx = {
    timer: {
      every: (_interval: number, poll: (context: object) => void) => {
        pollCursor = poll;
        return {};
      },
      after: () => ({ cancel() {} }),
    },
    notify() {},
    stop_propagation() {},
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
      modelPicker: null as object | null,
      data: {
        projectId: store.projectId,
        root: project,
        runs: [],
        changes: [],
        activeRevision: null as string | null,
        generation: 0,
        graph: {
          revision,
          ready: true,
          stages: data.form!.stages.map((stage: object) => ({
            ...stage,
            promptSource: "factory.yaml",
          })),
        },
      },
      nextEditorAction: "",
    },
    back() {
      this.state.factoryReview = null;
    },
    factoryEdit: draft,
    sync: () => false,
    editFactory(_: object, file: string | null, index?: number) {
      openView(this, cx, file, index);
    },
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
      assert.fail("Unexpected panel command " + String(request.command));
    },
    validate(_: object, action: Record<string, unknown>) {
      validations++;
      const { next, fromPreview, ...request } = action;
      const result = visualFactory(store, request);
      assert.ok(result.form, result.diagnostic?.message);
      if (hold) {
        hold = false;
        held = () =>
          editorReply(this, cx, { ...request, next, fromPreview }, result);
        return;
      }
      editorReply(this, cx, { ...request, next, fromPreview }, result);
      if (!request.workflow) return;
      assert.equal(this.state.nextEditorAction, "save");
      this.state.nextEditorAction = "";
      editorAction(this, cx, "save");
    },
  };
  function render() {
    actions.clear();
    gestures.clear();
    disabled.clear();
    borders.clear();
    labels.clear();
    icons.clear();
    scrollers.clear();
    ids.clear();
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
  const { initModelSearch } = await import(
    new URL("../../mod/views/model-picker.js", import.meta.url).href
  );
  initModelSearch(view);
  const modelSearch = Reflect.get(view, "modelSearch");
  const modelScroll = Reflect.get(view, "modelScroll");
  render();
  assert.ok(icons.has("mods/sheep-factory/icons/sheep-factory.svg"));
  assert.ok(
    labels.has("Basics") && labels.has("Workflow") && labels.has("Review"),
  );
  assert.ok(!actions.has("tab-Factory"));
  assert.ok(
    labels.has("Worker instructions") && labels.has("Model & thinking"),
  );
  await click("model-picker");
  assert.equal(
    view.state.modelPicker,
    editor().inputs[editor().index + ".model"],
  );
  await t.test("a listed model never opens as a custom ID", () => {
    const input = editor().inputs[editor().index + ".model"];
    const previous = input.value();
    input.set_value("gpt-5");
    Object.assign(view.state, {
      customModel: false,
      catalog: { source: "loading", models: [] },
    });
    render();
    assert.ok(!labels.has("Custom model ID") && actions.has("model-custom"));
    const models = [{ id: "gpt-5", levels: ["low", "medium", "high"] }];
    Object.assign(view.state, { catalog: { source: "bundled", models } });
    render();
    assert.ok(!labels.has("Custom model ID") && labels.has("gpt-5"));
    input.set_value("gpt-private");
    render();
    assert.ok(labels.has("Custom model ID"));
    input.set_value("gpt-5");
    render();
    assert.ok(labels.has("Custom model ID"), "Typing keeps the field open");
    Object.assign(view.state, { customModel: false });
    input.set_value(previous);
    Reflect.deleteProperty(view.state, "catalog");
  });
  await t.test(
    "model search filters the scrollable catalog without editing the draft",
    async () => {
      const prefix = editor().index + ".";
      const input = editor().inputs[prefix + "model"];
      const before = saveKey(draft);
      const models = [
        "gpt-1",
        "gpt-2",
        "gpt-3",
        "gpt-4",
        "gpt-5",
        "gpt-5-mini",
        "gpt-6",
      ].map((id) => ({ id, levels: ["low", "medium", "high"] }));
      Object.assign(view.state, { catalog: { source: "bundled", models } });
      render();
      assert.ok(scrollers.has("model-results"));
      assert.ok(labels.has("gpt-5-mini") && labels.has("gpt-1"));
      assert.ok(
        !actions.has("models-next") && labels.has("Local Codex catalog"),
      );
      modelScroll.scroll_to_item(6);
      modelSearch.type(" GPT- ", cx);
      render();
      assert.equal(modelScroll.index, 0);
      assert.ok(labels.has("gpt-1") && labels.has("gpt-5-mini"));
      modelSearch.type("MiNi", cx);
      render();
      assert.ok(labels.has("gpt-5-mini") && !labels.has("gpt-1"));
      assert.ok(!actions.has("model-inherit"));
      modelSearch.type("absent", cx);
      render();
      assert.ok(labels.has("No matching models") && !actions.has("model-0"));
      assert.ok(actions.has("model-custom") && actions.has("reasoning-high"));
      await click("clear-model-search");
      render();
      assert.equal(modelSearch.value(), "");
      assert.ok(actions.has("model-inherit") && labels.has("gpt-6"));
      assert.equal(saveKey(draft), before);
      modelSearch.type("mini", cx);
      const previous = input.value();
      const thinking = editor().inputs[prefix + "reasoning"].value();
      await click("model-0");
      assert.equal(input.value(), "gpt-5-mini");
      assert.equal(editor().inputs[prefix + "reasoning"].value(), thinking);
      assert.equal(view.state.modelPicker, input);
      view.state.modelPicker = null;
      await click("model-picker");
      render();
      assert.equal(modelSearch.value(), "");
      assert.ok(labels.has("gpt-5-mini"));
      assert.equal(modelScroll.index, 6);
      input.set_value(previous);
      Reflect.deleteProperty(view.state, "catalog");
    },
  );
  view.state.modelPicker = null;
  await click("back-basics");
  render();
  assert.ok(labels.has("Set up your factory"));
  assert.ok(labels.has("Set up workflow   →"));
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
  const { name, body } = editor().preview;
  const required = "Stage prompt is required.";
  const helper =
    "This stage is read-only. Its report is passed to the next stage.";
  assert.equal(body.placeholder, "Describe what this stage should do.");
  name.focus();
  name.set_value("Consolidate");
  name.blur();
  render();
  assert.ok(labels.has(helper) && !labels.has(required));
  assert.ok(disabled.has("apply-preview"));
  body.focus();
  render();
  assert.equal(borders.get(body), "#88bbff");
  assert.ok(!labels.has(required));
  body.blur();
  render();
  assert.equal(borders.get(body), "#cc4455");
  assert.ok(
    labels.has(required) &&
      [...labels].indexOf(required) < [...labels].indexOf(helper),
  );
  body.focus();
  body.set_value("   ");
  render();
  assert.ok(labels.has(required) && disabled.has("apply-preview"));
  body.set_value("Report missing tests.");
  render();
  assert.equal(borders.get(body), "#88bbff");
  assert.ok(!labels.has(required) && !disabled.has("apply-preview"));
  name.set_value("Build");
  render();
  assert.ok(disabled.has("apply-preview"));
  assert.equal(borders.get(name), "#cc4455");
  name.set_value("");
  render();
  assert.ok(labels.has("Stage name is required."));
  await click("cancel-preview");
  assert.deepEqual(visualChanges(editor()), { changes: {}, skills: [] });
  await click("add-stage-1");
  editor().preview.name.set_value("Verify");
  editor().preview.body.set_value("Report missing tests.");
  const stages = editor().form.stages.length;
  hold = true;
  await click("apply-preview");
  await click("cancel-preview");
  held!();
  assert.equal(
    editor().form.stages.length,
    stages,
    "A cancelled preview stays unapplied",
  );
  assert.equal(view.state.nextEditorAction, "");
  assert.equal(draft.token, null);
  await click("add-stage-1");
  render();
  assert.ok(!labels.has(required) && !labels.has("Stage name is required."));
  editor().preview.name.set_value("Verify");
  editor().preview.body.set_value("Report missing tests.");
  await click("apply-preview");
  assert.equal(editor().form.stages[2].name, "verify");
  assert.ok(draft.token);
  await click("show-yaml-diff");
  render();
  assert.ok(actions.has("edit-generated"));
  assert.deepEqual([...scrollers], ["workflow-diff"]);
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
  assert.ok(labels.has("Changes to the repository"));
  assert.ok(labels.has("Save & activate"));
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
  assert.ok(icons.has("mods/sheep-factory/icons/crown-wave.svg"));
  assert.ok(!icons.has("mods/sheep-factory/icons/sheep-factory.svg"));
  await click("new-worker");
  editor().preview.name.set_value("Verifier");
  render();
  assert.ok(!labels.has("Worker instructions are required."));
  editor().preview.body.focus();
  editor().preview.body.blur();
  render();
  assert.ok(labels.has("Worker instructions are required."));
  assert.ok(disabled.has("apply-preview"));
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
  assert.ok(icons.has("mods/sheep-factory/icons/crown-wave.svg"));
  assert.ok(labels.has("Expected output") && labels.has("Builder model"));
  assert.ok(!actions.has("model-picker"));
  await click("section-Automations");
  await click("new-automation");
  render();
  const automation = () => Reflect.get(draft, "automation");
  automation().panel.label.set_value("Nightly review");
  automation().panel.name.set_value("nightly-review");
  await click("automation-apply");
  const directory = "/Users/example/Projects/reminders/.factory";
  Object.assign(view.state.data, {
    repository: { directory, changed: ["factory.yaml"], deleted: [] },
  });
  render();
  assert.ok(disabled.has("draft-review"));
  assert.ok(labels.has("Add a trigger to review changes"));
  assert.ok(!labels.has("Fix the error to review changes"));
  assert.ok(!labels.has(directory));
  assert.ok(labels.has("automations/nightly-review/automation.md"));
  assert.ok(labels.has("factory.yaml changed on disk. Compare before saving."));
  assert.ok(labels.has("Compare changes"));
  Reflect.deleteProperty(view.state.data, "repository");
  await click("add-trigger");
  render();
  automation().panel.cron.set_value("0 2 * * 1-5");
  await click("automation-apply");
  render();
  assert.ok(labels.has("Weekdays at 02:00 UTC"));
  assert.ok(!labels.has("Add a trigger to review changes"));
  await click("add-trigger");
  await click("trigger-Custom event");
  render();
  automation().panel.custom.set_value("deployment.failed");
  await click("add-filter");
  render();
  const filter = automation().panel.filters[0];
  filter.key.set_value("environment");
  filter.value.set_value("production");
  Object.assign(view.state.data, {
    eventTriggers: [
      {
        automation: "staging",
        label: "Staging",
        trigger: {
          provider: "custom",
          event: "deployment.failed",
          filter: { environment: "staging" },
        },
      },
    ],
  });
  render();
  assert.ok(actions.has("copy-event"));
  const beforeTest = saveKey(draft);
  await click("event-test");
  const sample = automation().panel.test.editor;
  sample.set_value("{bad data");
  render();
  assert.ok(disabled.has("event-preview"));
  await click("event-reset");
  await click("event-preview");
  render();
  assert.ok(labels.has("1 of 2 automations matched"));
  assert.ok(labels.has('Expected "staging", received "production"'));
  assert.ok(!actions.has("event-review-0"));
  await click("event-edit-payload");
  sample.set_value('{"environment":"staging"}');
  await click("event-preview");
  render();
  assert.ok(labels.has('Expected "production", received "staging"'));
  (Reflect.get(view.state.data, "eventTriggers") as object[]).push({
    automation: "nightly-review",
    label: "Reminders service",
    trigger: {
      provider: "custom",
      event: "deployment.failed",
      filter: { service: "reminders" },
    },
  });
  await click("event-edit-payload");
  sample.set_value('{"environment":"staging","service":"reminders"}');
  await click("event-preview");
  render();
  assert.ok(labels.has("2 of 2 automations matched"));
  await click("event-done");
  assert.equal(saveKey(draft), beforeTest);
  assert.equal(automation().panel.test, null);
  await click("automation-apply");
  await click("section-YAML");
  const autoSource = () => Reflect.get(draft, "file").editor.value();
  assert.match(autoSource(), /provider: custom/);
  assert.match(autoSource(), /environment: production/);
  Reflect.get(draft, "file").editor.set_value(
    autoSource() + "Review changed files.\n",
  );
  await click("section-Blueprint");
  assert.equal(automation().prompt.value(), "Review changed files.");
  await click("automation-enabled-Off");
  await click("automation-target-popover");
  await click("automation-target-builder");
  await click("automation-overrides");
  await click("override-Model");
  render();
  automation().panel.model.set_value("different-model");
  await click("automation-apply");
  await click("target-Stage");
  await click("automation-cancel");
  await click("section-YAML");
  assert.match(autoSource(), /worker: builder/);
  assert.match(autoSource(), /model: different-model/);
  await click("section-Blueprint");
  await click("target-Stage");
  await click("replacement-stage-popover");
  await click("replacement-stage-review");
  await click("automation-apply");
  await click("section-YAML");
  assert.match(autoSource(), /stage: review/);
  assert.match(autoSource(), /enabled: false/);
  assert.match(autoSource(), /Review changed files/);
  assert.doesNotMatch(autoSource(), /worker:|model:/);
  await click("section-Blueprint");
  await click("factory-actions-popover");
  await click("rename-automation");
  render();
  automation().panel.name.set_value("deploy-check");
  await click("automation-apply");
  assert.ok(
    draftInput(draft).edits.some(
      (f: { path: string }) =>
        f.path === "automations/deploy-check/automation.md",
    ),
  );
  await click("factory-actions-popover");
  await click("delete-automation");
  await click("automation-apply");
  assert.ok(
    !draftInput(draft).edits.some((f: { path: string }) =>
      f.path.startsWith("automations/"),
    ),
  );
  await click("section-Workflow");
  await click("visual-tab-1");
  await click("stage-model");
  render();
  assert.ok(
    labels.has("Worker instructions") && labels.has("Model & thinking"),
  );
  await click("worker-execution");
  render();
  assert.ok(
    labels.has("EFFECTIVE ACCESS") &&
      labels.has("Runtime default  ·  All stages stay on one machine.") &&
      labels.has("MCP SERVERS") &&
      labels.has("None. The worker uses only the repository."),
  );
  assert.ok(labels.has("Worker settings"));
  await click("harness-1.-popover");
  await click("choose-claude-code");
  assert.equal(editor().inputs["1.harness"].value(), "claude-code");
  assert.equal(editor().inputs["1.model"].value(), "claude-sonnet-4-6");
  await click("inherit-settings");
  assert.equal(editor().inputs["1.harness"].value(), "");
  await click("worker-instructions");
  await click("worker-stage");
  await click("stage-skill-retry");
  assert.equal(editor().selectedSkill.worker, "builder");
  await click("view-shared");
  render();
  assert.ok(
    [...labels].some(
      (text) =>
        text.includes("Shared edits apply to") && !text.includes("Builder"),
    ),
  );
  assert.ok(!actions.has("skill-scope-builder"));
  await click("manage-overrides");
  await click("skill-scope-builder");
  assert.equal(editor().selectedSkill.worker, "builder");
  await click("section-YAML");
  await click("source-view-shared");
  assert.equal(Reflect.get(draft, "file").path, "skills/retry/SKILL.md");
  await click("section-Blueprint");
  await click("section-Workflow");
  assert.ok(
    actions.has("workflow-defaults") && actions.has("workflow-nav-Revisions"),
  );
  assert.ok(!actions.has("back-basics"));
  await click("visual-tab-3");
  render();
  assert.ok(labels.has("Owner & scoring"));
  await click("decision-details");
  render();
  assert.ok(labels.has("Choose accept, rework with feedback, or discard."));
  await click("settings-selector-popover");
  await click("settings-2");
  render();
  assert.ok(labels.has("Runner definitions") && labels.has("FACTORY HOOKS"));
  await click("settings-selector-popover");
  await click("settings-0");
  const attempts = editor().inputs.attempts;
  const initialAttempts = attempts.value();
  const attemptsError = "Enter a whole number above 0.";
  attempts.focus();
  attempts.set_value("0");
  Object.assign(draft, {
    diagnostic: {
      field: "/x-herdr/maxAttempts",
      message: "Use a positive integer.",
    },
  });
  render();
  assert.ok(!labels.has(attemptsError));
  assert.ok(!labels.has("Fix errors to review changes"));
  assert.ok(
    ![...labels].some((label) => label.includes("/x-herdr/maxAttempts")),
  );
  assert.ok(disabled.has("draft-review"));
  attempts.blur();
  render();
  assert.ok(
    labels.has(attemptsError) && labels.has("Includes the first attempt."),
  );
  assert.equal(borders.get(attempts), "#cc4455");
  attempts.set_value(initialAttempts);
  Object.assign(draft, { diagnostic: null });
  render();
  assert.ok(!labels.has(attemptsError));
  await click("section-Workflow");
  await click("next-stage-popover");
  await click("insert-next");
  editor().preview.name.set_value("Report");
  editor().preview.body.set_value("Explain the evidence.");
  await click("apply-preview");
  await click("visual-tab-0");
  await click("next-stage-popover");
  await click("move-next-report");
  await click("visual-tab-0");
  await click("edit-routes");
  await click("add-route");
  const routes = editor().preview.rows;
  routes[0].when.set_value("A report is needed.");
  routes[1].when.set_value("The fix is clear.");
  await click("route-1--1");
  await click("apply-routes");
  assert.equal(editor().form.stages[0].to[0].when, "The fix is clear.");
  render();
  assert.ok(
    labels.has("First match wins. No match pauses the run for inspection."),
  );
  await click("edit-routes");
  await click("route-0-0");
  editor().preview.rows[0].when.set_value("");
  await click("apply-routes");
  assert.equal(editor().form.stages[1].name, "report");
  await click("visual-tab-1");
  await click("remove-stage");
  await click("visual-tab-1");
  await click("section-Workers");
  await click("worker-selector-popover");
  render();
  assert.ok(actions.has("select-worker-verifier"));
  const search = Reflect.get(view, "selectorSearch");
  search.set_value("verif");
  render();
  assert.ok(
    actions.has("select-worker-verifier") &&
      !actions.has("select-worker-builder"),
  );
  search.set_value("unknown");
  render();
  assert.ok(labels.has("No matching workers"));
  await click("create-worker");
  editor().preview.name.set_value("Patcher");
  editor().preview.body.set_value("Apply requested fixes.");
  await click("apply-preview");
  assert.equal(editor().form.stages[1].worker, "builder");
  await click("worker-selector-popover");
  await click("select-worker-builder");
  editor().inputs["1.instructions"].set_value("Pending edits.");
  await click("factory-actions-popover");
  await click("delete-worker");
  render();
  assert.ok(labels.has("Reassign Build") && labels.has("Worker instructions"));
  await click("close-delete");
  assert.equal(editor().form.stages[1].worker, "builder");
  assert.equal(editor().inputs["1.instructions"].value(), "Pending edits.");
  await click("factory-actions-popover");
  await click("delete-worker");
  await click("replacement-popover");
  await click("replace-patcher");
  await click("confirm-delete");
  render();
  assert.ok(labels.has("Delete Builder?"));
  await click("confirm-delete");
  assert.equal(editor().form.stages[1].worker, "patcher");
  await click("section-Workflow");
  await click("visual-tab-1");
  const checkout = view.state.data.root;
  const bound = checkout + "/config/my-factory";
  Object.assign(view.state.data, {
    repository: { directory: bound, changed: ["factory.yaml"], deleted: [] },
  });
  render();
  assert.ok(!labels.has(bound));
  assert.ok(labels.has("factory.yaml changed on disk. Compare before saving."));
  assert.ok(actions.has("edit-gates") && actions.has("edit-routes"));
  resize(1660);
  assert.ok(actions.has("edit-gates") && actions.has("edit-routes"));
  assert.ok(!labels.has(bound));
  resize(818);
  await click("section-YAML");
  render();
  assert.ok(labels.has("config/my-factory/factory.yaml"));
  assert.ok(!labels.has(bound));
  Reflect.deleteProperty(view.state.data, "repository");
  const source = () => Reflect.get(draft, "file");
  assert.match(source().editor.value(), /^blueprint:/);
  await click("workflow-defaults");
  await click("open-workflow");
  assert.equal(source().scope.section, "Workflow");
  await click("workflow-defaults");
  const defaults = source().editor.value();
  assert.doesNotMatch(defaults, /^blueprint:/m);
  // A programmatic native edit can precede its debounced callback.
  source().editor.set_value(
    defaults.replace("maxAttempts: 3", "maxAttempts: 0"),
  );
  source().pendingCheck = { cancel() {} };
  source().checkDue = 0;
  pollCursor!(cx);
  assert.equal(source().issues[0].field, "/x-herdr/maxAttempts");
  source().editor.set_value(defaults);
  pollCursor!(cx);
  assert.deepEqual(source().issues, []);
  source().pendingCheck = null;
  await click("section-Workers");
  assert.equal(source().path, "workers/patcher/worker.md");
  await click("worker-selector-popover");
  await click("select-worker-verifier");
  assert.equal(source().path, "workers/verifier/worker.md");
  await click("factory-actions-popover");
  await click("edit-all-source");
  render();
  assert.ok(actions.has("exit-full-source") && !actions.has("section-Workers"));
  assert.ok(icons.has("mods/sheep-factory/icons/crown-wave-16.svg"));
  await click("exit-full-source");
  // Unchanged files reuse the last form instead of asking the CLI again.
  const checks = validations;
  await click("section-Blueprint");
  assert.equal(validations, checks);
  assert.equal(editor().pane, "worker");
  assert.equal(editor().form.stages[1].worker, "patcher");
  await click("section-YAML");
  const edited = source().editor.value();
  assert.match(edited, /Read the results\./);
  source().editor.set_value(edited.replace("the results", "every result"));
  await click("section-Blueprint");
  assert.equal(validations, checks + 1, "Changed files need a fresh form");
  assert.match(JSON.stringify(editor().form), /Read every result\./);
  await click("section-Workflow");
  Object.assign(view.state, { factorySection: null });
  // Scrolling past both problems must leave the problem link and heading usable.
  const yaml = draft.files.find(
    (file: { path: string }) => file.path === "factory.yaml",
  );
  yaml.scope = null;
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
  Object.assign(view, { sourceSize: { width: 572, height: 360 } });
  render();
  assert.deepEqual([...scrollers], ["destinations"]);
  assert.ok(labels.has("2 errors") && labels.has("1 of 2"));
  assert.ok(ids.has("source-scrollbar") && ids.has("error-row-14"));
  assert.ok(!labels.has("Use a positive integer."));
  assert.ok(disabled.has("draft-review") && disabled.has("section-Blueprint"));
  const layout = yaml.layout;
  gestures.get("source-line-1-on_mouse_down")!({ position: { y: 0 } }, cx);
  gestures.get("source-scrollbar-on_window_mouse_move")!(
    { position: { y: 360 } },
    cx,
  );
  gestures.get("source-scrollbar-on_window_mouse_up")!({}, cx);
  render();
  assert.ok(!ids.has("error-row-14") && ids.has("problem-mark-14"));
  assert.ok(icons.has("mods/sheep-factory/icons/up.svg"));
  assert.equal(yaml.offset, layout.height - 360);
  gestures.get("source-editor-on_scroll_wheel")!({ delta: { y: 10000 } }, cx);
  render();
  assert.equal(yaml.offset, 0);
  const last = "source-line-" + layout.rows.length;
  gestures.get(last + "-on_mouse_down")!({ position: { y: 360 } }, cx);
  await click(last);
  render();
  assert.ok(!ids.has("error-row-14"));
  await click("jump-to-error");
  render();
  assert.ok(labels.has("Use a positive integer.") && labels.has("Line 14"));
  assert.equal(selection, "maxAttempts: 0");
  await click("problem-next");
  assert.equal(selection, "shadowThreshold: 12");
  render();
  assert.ok(labels.has("2 of 2"));
  await click("problem-previous");
  assert.equal(selection, "maxAttempts: 0");
  await click("problem-open-14");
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
  await click(marks()[0]!);
  render();
  assert.ok(ids.has("error-row-" + line) && labels.has('Add "prompt".'));
  assert.equal(selection, "consider:");
  await click("problem-next");
  render();
  assert.ok(labels.has('Add "to".') && labels.has("2 of 2"));
  assert.equal(selection, "consider:");
  assert.equal(yaml.editor.value(), invalid);
  invalid = yaml.content;
  render();
  assert.deepEqual(marks(), []);
  assert.ok(ids.has("source-scrollbar") && !ids.has("source-correction"));
  assert.ok(!actions.has("jump-to-error"));
  assert.equal(yaml.layout.width, layout.width);
  invalid = yaml.content.replace(
    "      worker: foreman",
    "      worker: forema",
  );
  const { diagnostic } = prepareDraft(
    store,
    {
      mode: "edit",
      source: revision,
      token: draft.token,
      edits: [{ path: yaml.path, content: invalid }],
    },
    false,
  );
  assert.equal(diagnostic?.line, 22);
  Object.assign(draft, { diagnostic });
  yaml.offset = 0;
  render();
  assert.ok(icons.has("mods/sheep-factory/icons/down.svg"));
  await click("jump-to-error");
  render();
  assert.ok(labels.has("Unknown worker"));
  assert.ok(labels.has("Replace “forema” with “foreman” in factory.yaml."));
  assert.equal(selection, "worker: forema");
  gestures.get("source-viewport-on_mouse_down")!({}, cx);
  render();
  assert.ok(!ids.has("source-correction"));
  const hover = gestures.get("problem-open-22-on_hover")!;
  hover(true, cx);
  render();
  assert.ok(ids.has("source-correction"));
  hover(false, cx);
  const { pollAlerts } = await import(
    new URL("../../mod/views/source-editor.js", import.meta.url).href
  );
  let focused = true;
  const focusContext = { focus_handle: () => ({ is_focused: () => focused }) };
  pollAlerts(view, yaml, focusContext);
  render();
  assert.ok(ids.has("source-correction"));
  focused = false;
  pollAlerts(view, yaml, focusContext);
  render();
  assert.ok(!ids.has("source-correction"));
  Object.assign(draft, { diagnostic: null });
  invalid = yaml.content.replace("maxAttempts: 3", "maxAttempts: 4");
  Object.assign(view.state.data, { factoryDraft: { token: "elsewhere" } });
  render();
  assert.ok(
    labels.has("Draft conflict") &&
      actions.has("reload-draft") &&
      !actions.has("draft-activate"),
  );
  assert.ok([...labels].some((text) => text.includes("+  maxAttempts: 4")));
  const originalToken = draft.token;
  await click("draft-review");
  assert.equal(draft.token, originalToken);
  assert.equal(view.state.factoryReview, null);
  await click("back-conflict");
  render();
  assert.ok(actions.has("inspect-conflict"));
  await click("inspect-conflict");
  assert.equal(yaml.editor.value(), invalid);
  Object.assign(view.state, { editing: false, page: "Runs" });
  render();
  assert.ok(!labels.has("Newest first"));
  Object.assign(view.state, {
    page: "Work",
    editing: false,
    justBound: true,
  });
  render();
  assert.ok(labels.has("Ready for your first run"));
  Object.assign(view.state, { justBound: false });
  render();
  assert.ok(
    labels.has("Ready for your first run") && actions.has("edit-workflow"),
  );
  Object.assign(view.state, { justBound: true });
  assert.ok(actions.has("first-run") && actions.has("section-Schedules"));
  await click("toggle-sidebar");
  render();
  assert.ok(actions.has("section-Workers") && !labels.has("Workers"));
  await click("toggle-sidebar");
  render();
  assert.ok(labels.has("Workers"));
  function resize(width: number) {
    gestures.get("factory-panel-on_size_change")!({ width, height: 698 }, cx);
    render();
  }
  const load = (name: string) =>
    import(new URL("../../mod/views/" + name, import.meta.url).href);
  const { reviewChanges } = await load("factory-review.js");
  labels.clear();
  reviewChanges(view, element("review"), {
    repository: { directory: bound, conflicts: [], writes: 1, activation: [] },
    changes: [{ path: "factory.yaml", kind: "Modified" }],
  });
  assert.ok(labels.has("Save to") && labels.has(bound));
  assert.ok(labels.has("factory.yaml"));
  await t.test(
    "compare disk edits directly and review all files with one click",
    async () => {
      const { repositoryFooter } = await load("repository.js");
      const conflicts = ["a", "b"].map((path) => ({
        path,
        original: "keep\nold",
        disk: "keep\nnew",
        draft: "keep\nold",
        canReplace: true,
      }));
      const review = {
        repository: { directory: bound, conflicts, fingerprint: "files" },
      };
      const requests: object[] = [];
      const panel = {
        ...view,
        narrow: false,
        state: { ...view.state, factoryReview: review },
        submit: (_: object, request: object) => requests.push(request),
      };
      function draw() {
        actions.clear();
        labels.clear();
        reviewChanges(panel, element("review"), review);
        repositoryFooter(panel, review);
      }
      draw();
      assert.ok(labels.has("-old") && labels.has("+new"));
      assert.ok(!labels.has("keep\nold"));
      assert.ok(labels.has("Use disk for all"));
      for (const hint of ["Esc", "⌘E", "⌘↩", "⇧⌘↩"])
        assert.ok(labels.has(hint));
      panel.narrow = true;
      draw();
      assert.ok(labels.has("Use disk for all"));
      assert.ok(!labels.has("⇧⌘↩") && !labels.has("Esc"));
      panel.narrow = false;
      panel.state.pending = true;
      draw();
      assert.ok(!labels.has("⌘↩") && !labels.has("Esc"));
      panel.state.pending = false;
      draw();
      assert.ok(!actions.has("resolve-combine"));
      actions.get("compare-full")!({}, cx);
      draw();
      assert.ok(labels.has("keep\nold") && labels.has("keep\nnew"));
      assert.equal(requests.length, 0);
      actions.get("resolve-all")!({}, cx);
      assert.deepEqual(requests, [
        {
          command: "reviewFactory",
          resolution: {
            fingerprint: "files",
            choices: { a: "disk", b: "disk" },
          },
        },
      ]);
    },
  );
  await t.test(
    "branch maps show the preview loop, owner choices and actual rework destination",
    async () => {
      const { diagram } = await load("workflow.js");
      const form = {
        branched: true,
        settings: { checks: [{ id: "node-test" }] },
        stages: [
          { name: "scope", worker: "foreman", to: "preview" },
          {
            name: "preview",
            worker: "strategist",
            gates: { next: { prompt: "What next?" } },
            gateOrder: ["next"],
            to: [
              { stage: "preview", when: 'Gate "next" = "Revise preview"' },
              { stage: "draft", when: 'Gate "next" = "Draft"' },
            ],
          },
          { name: "draft", worker: "writer", to: "review" },
          {
            name: "review",
            worker: "editor",
            gates: { disposition: {} },
            to: [{ stage: "draft" }, { stage: "end" }],
          },
        ],
      };
      const panel = { ...view, state: { ...view.state, stageIndex: 1 } };
      labels.clear();
      tooltips.clear();
      icons.clear();
      actions.clear();
      diagram(panel, null, { form, index: 1 });
      for (const value of [
        "Preview",
        "Revise preview",
        "Draft",
        "Writer",
        "Independent checks",
        "Rework",
        "1 question for you",
        "Decision",
      ])
        assert.ok(labels.has(value), value);
      assert.ok(!labels.has("Build"));
      assert.ok(tooltips.has("Rework → Draft"));
      assert.ok(tooltips.has('Gate "next" = "Revise preview" → Preview'));
      assert.ok(icons.has("mods/sheep-factory/icons/left.svg"));
      assert.ok(!actions.has("workflow-rework"));
      actions.get("visual-tab-2")!({}, cx);
      assert.equal(panel.state.stageIndex, 2);
      actions.get("visual-tab-4")!({}, cx);
      assert.equal(panel.state.stageIndex, 4);
      const visual = { form, index: 1, pane: null };
      diagram({ ...panel, factoryEdit: { visual } }, null);
      actions.get("workflow-rework")!({}, cx);
      assert.equal(visual.pane, "rework");
      assert.equal(visual.index, form.stages.length);
    },
  );
  const { optionsHeight } = await load("model-picker.js");
  const { measure } = await load("workflow-ui.js");
  const sizing = {
    state: { error: "", notice: "" },
    panelHeight: 700,
    workspaceWidth: 632,
    heights: undefined as Record<string, number> | undefined,
  };
  assert.equal(optionsHeight(sizing), 389);
  let sized: Gesture = () => {};
  const target = { on_size_change: (fn: Gesture) => (sized = fn) };
  measure(sizing, "workspace", target);
  sized({ width: 632, height: 500 }, cx);
  assert.equal(optionsHeight(sizing), 311);
  measure(sizing, "notices", target);
  sized({ width: 632, height: 60 }, cx);
  assert.equal(optionsHeight(sizing), 311);
  sizing.state.notice = "Draft restored.";
  assert.equal(optionsHeight(sizing), 237);
  sizing.workspaceWidth = 388;
  assert.equal(optionsHeight(sizing), 150);
  for (const width of [768, 767, 700, 699, 520, 519]) {
    resize(width);
    assert.equal(labels.has("Workers"), width >= 768);
    assert.equal(actions.has("section-Workers"), width >= 520);
    assert.equal(Reflect.get(view, "compactWorkflow"), width < 700);
    assert.equal(
      Reflect.get(view, "workspaceWidth"),
      width - (width >= 768 ? 188 : width >= 520 ? 54 : 0),
    );
  }
  assert.ok(!actions.has("section-Workers") && actions.has("toolbar-new-run"));
  await click("toggle-sidebar");
  render();
  assert.ok(actions.has("section-Workers") && actions.has("close-drawer"));
  assert.ok(
    actions.has("first-run"),
    "Opening the drawer leaves the workspace mounted",
  );
  await click("drawer-scrim");
  render();
  assert.ok(!actions.has("close-drawer"));
  await click("toggle-sidebar");
  await click("close-drawer");
  render();
  assert.ok(actions.has("first-run") && !actions.has("close-drawer"));

  await click("toggle-sidebar");
  resize(768);
  assert.ok(!actions.has("close-drawer") && labels.has("Workers"));
  resize(818);
  const snapshot = "pinned-revision";
  Object.assign(view.state, {
    page: "Revisions",
    revision: snapshot,
    source: { revision: snapshot, path: "factory.yaml", loaded: true },
    justBound: false,
  });
  Object.assign(view.state.data, {
    revisions: [{ digest: snapshot }, { digest: revision }],
    graph: {
      revision: snapshot,
      ready: true,
      sources: ["factory.yaml", "stages/implement.md"],
    },
  });
  const visits: unknown[][] = [];
  Object.assign(view, {
    inspectSource: (_: object, revision: string, index: number) =>
      visits.push(["read", revision, index]),
    navigate: (_: object, page: string, _selected: null, revision: string) =>
      visits.push([page, revision]),
  });
  render();
  assert.ok(labels.has("Read only") && !actions.has("draft-review"));
  await click("revision-source-file-popover");
  await click("revision-file-1");
  await click("section-Blueprint");
  await click("select-revision-popover");
  await click("history-revision-1");
  assert.deepEqual(visits, [
    ["read", snapshot, 1],
    ["Blueprint", snapshot],
    ["YAML", revision],
  ]);
  Object.assign(view.state, { source: null });
  await click("revision-file-0");
  assert.deepEqual(visits.at(-1), ["read", snapshot, 0]);
  Object.assign(view.state, { revision: null });
  Object.assign(view.state.data, {
    history: {
      activeRevision: revision,
      generation: 3,
      history: [
        {
          kind: "restore",
          generation: 3,
          previous: snapshot,
          revision,
          actor: "Owner",
          at: "today",
        },
        {
          kind: "manual",
          generation: 2,
          previous: revision,
          revision: snapshot,
          actor: "Owner",
          at: "yesterday",
        },
      ],
    },
  });
  render();
  assert.ok(labels.has("Generation 1 · " + revision.slice(0, 10)));
  assert.ok(labels.has("Generation 3 · " + revision.slice(0, 10)));
  assert.ok(
    actions.has("restore-generation-2") && !actions.has("restore-generation-1"),
  );
  await click("toggle-decisions");
  render();
  assert.ok([...labels].some((text) => text.includes("RESTORED")));
  await click("section-YAML");
  assert.deepEqual(visits.at(-1), ["YAML", revision]);

  // Reopening a broken draft has no visual form. The resource menus must
  // still follow the sidebar, including when returning from all files.
  const current = openEditor(store, { source: revision });
  autosave(store, {
    source: revision,
    token: current.token,
    visual: null,
    edits: [
      {
        path: yaml.path,
        content: yaml.content.replace(
          "      worker: foreman",
          "      worker: forema",
        ),
      },
    ],
  });
  const broken = openEditor(store, { source: revision });
  assert.ok(!broken.form && broken.diagnostic);
  Object.assign(view.state, {
    page: "Blueprint",
    factorySection: "Workflow",
    requestedFile: null,
    visualIndex: 0,
    fullSource: false,
  });
  Object.assign(view.state.data, {
    activeRevision: revision,
    graph: {
      revision,
      ready: true,
      stages: data.form!.stages.map((stage: { promptFile: string | null }) => ({
        ...stage,
        promptSource: stage.promptFile ?? "factory.yaml",
      })),
    },
  });
  editorReply(view, cx, { command: "openFactoryDraft" }, broken);
  const selected = () => Reflect.get(view.factoryEdit, "file");
  const menu = async () => {
    await click("file-selector-popover");
    render();
    return [...actions.keys()].filter((key) => key.startsWith("draft-file-"))
      .length;
  };
  assert.match(selected().editor.value(), /^blueprint:/);
  assert.equal(await menu(), 2);
  assert.ok(labels.has("Blueprint") && labels.has("Build prompt"));
  await click("draft-file-1");
  assert.equal(selected().path, "stages/implement.md");
  await click("section-Workers");
  assert.equal(await menu(), 3);
  assert.ok(labels.has("Foreman") && !labels.has("Build prompt"));
  await click("section-Skills");
  assert.equal(await menu(), 2);
  assert.ok(labels.has("retry · Shared") && labels.has("retry · Builder"));
  await click("workflow-defaults");
  assert.doesNotMatch(selected().editor.value(), /^blueprint:/m);
  assert.equal(await menu(), 2);
  assert.ok(labels.has("Delivery scoring"));
  await click("section-Workflow");
  await click("factory-actions-popover");
  await click("edit-all-source");
  assert.equal(await menu(), broken.files.length);
  assert.ok(labels.has("workers/builder/worker.md"));
  await click(
    "draft-file-" +
      broken.files.findIndex(
        (f: { path: string }) => f.path === "workers/builder/worker.md",
      ),
  );
  await click("exit-full-source");
  assert.match(selected().editor.value(), /^blueprint:/);
  assert.equal(await menu(), 2);

  {
    // A source-only import has no blueprint, worker form or execution controls.
    const path = "webhooks/alerts.yaml";
    const diagnostic = {
      file: path,
      field: "/",
      code: "unsupported",
      message: "Webhook execution is unavailable.",
    };
    Object.assign(view.state, {
      fullSource: true,
      requestedFile: path,
      visualIndex: undefined,
      revision: "offline",
    });
    Object.assign(view.state.data, {
      activeRevision: null,
      factoryDraft: null,
      graph: {
        revision: "offline",
        stages: [],
        ready: false,
        inspection: true,
        diagnostics: [diagnostic],
      },
    });
    editorReply(
      view,
      cx,
      { command: "openFactoryDraft" },
      {
        source: "offline",
        projectId: store.projectId,
        token: null,
        files: [
          { path: "factory.yaml", content: "schemaVersion: 0.2.0" },
          {
            path,
            content: "secretName: ALERT\n",
          },
        ],
        edits: [],
        diagnostic,
      },
    );
    render();
    assert.equal(selected().path, path);
    assert.ok([...labels].some((text) => text.includes("Source only")));
    assert.ok(disabled.has("draft-review"));
    assert.ok(disabled.has("section-Blueprint") && labels.has("Edit workflow"));
    assert.ok(labels.has("Switch file") && !actions.has("jump-to-error"));
    assert.equal(await menu(), 2);
    await click("draft-file-0");
    assert.equal(selected().path, "factory.yaml");
  }
});

test("reverting either YAML section keeps pending edits in the other", async () => {
  const { scopeFor, completeSource } = await import(
    new URL("../../mod/views/source-scope.js", import.meta.url).href
  );
  const settings = "name: factory\n",
    blueprint = "blueprint:\n  stages: {}\n";
  const file = { path: "factory.yaml", content: settings + blueprint };
  const changed = "name: pending\n",
    workflow = "blueprint: {}\n";
  const current = changed + workflow;
  for (const [section, expected] of [
    ["Settings", settings + workflow],
    ["Workflow", changed + blueprint],
  ]) {
    const scope = scopeFor(file, current, section);
    assert.equal(
      completeSource({
        current,
        scope,
        editor: { value: () => scope.visible },
      }),
      current,
    );
    assert.equal(
      completeSource({
        current,
        scope,
        editor: { value: () => scope.original },
      }),
      expected,
    );
  }
  assert.equal(scopeFor(file, "blueprint: [", "Workflow"), null);
});

test("Factory groups edits by affected definition and keeps restored generations distinct", async () => {
  const { generations, editSummary } = await import(
    new URL("../../mod/views/factory-model.js", import.meta.url).href
  );
  const form = {
    workers: [{ file: "workers/build/worker.md", prefix: "1." }],
    stages: [{}, { promptFile: "stages/build.md" }],
  };
  assert.equal(
    editSummary(form, [{ path: "workers/build/worker.md" }], {
      changes: { "1.model": "new", "1.reasoning": "high" },
      skills: [],
    }),
    "1 worker changed",
  );
  assert.equal(
    editSummary(form, [{ path: "stages/build.md" }], {
      changes: { "1.prompt": "changed" },
      skills: [],
    }),
    "1 prompt changed",
  );
  assert.equal(
    editSummary(form, [], {
      changes: {},
      skills: [
        { name: "retry", worker: "build" },
        { name: "retry", worker: "" },
      ],
    }),
    "2 skills changed",
  );
  assert.deepEqual(
    generations({
      generation: 3,
      activeRevision: "base",
      history: [
        { kind: "reject", generation: 3, revision: "other" },
        { kind: "manual", generation: 2, previous: "base", revision: "next" },
        { kind: "restore", generation: 3, previous: "next", revision: "base" },
      ],
    }),
    [
      { generation: 3, digest: "base", kind: "restore" },
      { generation: 2, digest: "next", kind: "manual" },
      { generation: 1, digest: "base" },
    ],
  );
});

test("Source maps wrapped rows and grouped errors to stable positions", async () => {
  const { sourceLayout, caretPoint, pitch, direction, segments } = await import(
    new URL("../../mod/views/source-layout.js", import.meta.url).href
  );
  const source =
    "    prompt: " +
    "verify the new worker ".repeat(6) +
    "\n    worker: bad\n" +
    "one\n".repeat(200);
  const layout = sourceLayout(source, 300);
  const [wrapped, worker] = layout.rows;
  assert.ok(wrapped.height > pitch);
  assert.equal(worker.top, wrapped.height);
  assert.equal(caretPoint(layout, source.indexOf("bad")).y, worker.top);
  assert.equal(direction(worker, 0, worker.top), "down");
  assert.equal(direction(worker, worker.top, pitch), null);
  assert.equal(direction(worker, worker.top + 1, pitch), "up");
  assert.equal(direction(worker, worker.top - 1, pitch), "down");
  assert.equal(direction(worker, worker.top + pitch, pitch), "up");
  const issues = [{ line: 1 }, { line: 2 }, { line: 2 }, { line: 203 }];
  const marks = segments(layout.rows, 0, 100, issues);
  assert.equal(marks.length, 20);
  assert.deepEqual(marks[0].errors, issues.slice(0, 3));
  assert.ok(marks[0].visible && !marks.at(-1).visible);
  assert.deepEqual(marks.at(-1).errors, [issues[3]]);
});
