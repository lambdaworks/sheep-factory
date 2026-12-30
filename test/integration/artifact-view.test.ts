import { test } from "node:test";
import assert from "node:assert/strict";
import { panelElements } from "../support/panel-elements.ts";
import { panelData } from "../support/panel-data.ts";

test("artifacts open from the question and review and keep the run actions separate", async (t) => {
  const { labels, actions, element } = panelElements(t);
  const load = (name: string) =>
    import(new URL("../../mod/views/" + name, import.meta.url).href);
  const { detail, runActions } = await load("delivery.js");
  const { runView } = await load("run-model.js");
  const { previewKey } = await load("artifacts.js");
  const data = panelData();
  const r = Object.assign(data.detail, {
    artifacts: [
      {
        id: "build:0",
        name: "Flow",
        type: "mermaid",
        description: "How a retry works",
        stage: "implement",
        attempt: 1,
        asked: true,
      },
    ],
  });
  const saved: string[] = [];
  const requested: string[] = [];
  const view = {
    state: { data, page: "Work", online: true },
    rowFocus: new Map(),
    previews: new Map(),
    run: runView(r),
    loadPreviews: () => requested.push(view.run.files[view.run.file].name),
    reason: { value: () => "", focus() {} },
    saveArtifact: (_: object, _run: object, item: { id: string }) =>
      saved.push(item.id),
  };
  const render = () => {
    labels.length = 0;
    actions.clear();
    detail(view, element("body"), r);
    runActions(view, r);
  };
  render();
  actions.get("run-tab-artifacts")!();
  render();
  assert.ok(labels.includes("Drawing preview…") && actions.has("rework"));
  view.previews.set(previewKey(r, r.artifacts[0]), {
    reason: "The image contains a script.",
    source: "<script>",
  });
  render();
  assert.ok(
    labels.includes("The image contains a script. Here is the source."),
  );
  actions.get("open-artifact-build:0")!();
  render();
  assert.ok(!actions.has("accept") && !actions.has("artifact-source"));
  actions.get("save-artifact")!();
  assert.deepEqual(saved, ["build:0"]);
  view.previews.set(previewKey(r, r.artifacts[0]), {
    path: "data/a.svg",
    width: 10,
    height: 10,
    source: "flowchart LR",
  });
  render();
  assert.ok(actions.has("artifact-source"));
  actions.get("close-artifact")!();
  render();
  assert.ok(actions.has("rework") && !actions.has("save-artifact"));
  r.candidate.diff +=
    "\ndiff --git a/export.png b/export.png\nnew file mode 100644\nindex 0..1\nBinary file changed. Content not shown.";
  view.run = runView(r);
  render();
  actions.get("file-1")!();
  render();
  assert.deepEqual(requested, ["export.png"]);
  assert.ok(labels.includes("Drawing preview…"));
  const image = view.run.files[1].preview;
  assert.equal(image.id, "patch:" + r.candidate.digest + ":export.png");
  view.previews.set(previewKey(r, image), {
    path: "data/export.png",
    width: 1080,
    height: 1350,
  });
  render();
  assert.ok(!labels.join(" ").includes("Binary file changed"));
  actions.get("open-artifact-" + image.id)!();
  render();
  assert.ok(!actions.has("accept"));
  actions.get("save-artifact")!();
  assert.equal(saved.at(-1), image.id);
  actions.get("close-artifact")!();
  render();
  assert.equal(view.run.file, 1);
  assert.ok(actions.has("rework"));
  Object.assign(r, {
    state: "await_gate",
    gateEvidence: "The plan.",
    pendingGate: {
      stage: "implement",
      prompt: "Is it right?",
      outputs: "Reply go.",
      gateId: "g",
      visit: 1,
      total: 1,
      index: 0,
    },
  });
  view.run = runView(r);
  render();
  assert.ok(labels.indexOf("The plan.") < labels.indexOf("Flow"));
  assert.ok(labels.indexOf("Flow") < labels.indexOf("Your answer"));
});
