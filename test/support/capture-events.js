// F58–F60 and W22–W23. No clipboard changes, grants or launches.
import data from "./data.js";
import { editorReply } from "./views/factory-editor.js";
import { prepareAutomation } from "./views/automations.js";
import { startTest } from "./views/event-test.js";

export const prefix = "E",
  count = 5;
export function frame(v, cx, i) {
  const draft = JSON.parse(JSON.stringify(data.draft));
  const filter = { environment: "production", service: "reminders" };
  const trigger = { provider: "custom", event: "deployment.failed", filter };
  const automation = "deploy-triage",
    label = "Deployment triage",
    generation = 7;
  const path = "automations/" + automation + "/automation.md";
  const task = {
    task: "Investigate the failed deployment and propose a fix.",
    acceptance: "Reproduce the failure and verify the fix with a test.",
    seconds: 120,
  };
  const spec = {
    automation,
    label,
    generation,
    trigger,
    task,
    taskType: "Automation",
    revision: draft.source,
  };
  const row = { id: "triage", review: "current", enabled: i === 5 };
  const d = {
    ...data,
    activeRevision: draft.source,
    projectId: draft.projectId,
    root: "/Users/example/Projects/reminders",
    generation,
  };
  Object.assign(v.state, {
    data: d,
    online: true,
    page: i < 4 ? "Blueprint" : "Runs",
    editing: i < 4,
  });
  if (i < 4) {
    d.eventTriggers = [
      { ...row, automation, label, generation, trigger },
      {
        automation: "staging",
        label: "Staging diagnostics",
        trigger: { ...trigger, filter: { ...filter, environment: "staging" } },
      },
    ];
    draft.edits.push({
      path,
      content:
        "---\ndisplayName: " +
        label +
        "\ntriggers: " +
        JSON.stringify([trigger]) +
        "\n---\n\n" +
        task.task +
        "\n",
    });
    Object.assign(v.state, {
      factorySection: "Automations",
      requestedFile: "factory.yaml",
      visualIndex: undefined,
    });
    editorReply(v, cx, { command: "openFactoryDraft" }, draft);
    const panel = { kind: "Edit trigger", index: 0 };
    v.factoryEdit.automation = { path, panel };
    prepareAutomation(v);
    if (i > 1) {
      startTest(panel, trigger, cx);
      const payload = { ...filter, version: "2.8.1", region: "eu-west-1" };
      panel.test.editor.set_value(JSON.stringify(payload, null, 2));
      if (i === 3) panel.test.payload = payload;
    }
  } else {
    v.factoryEdit = null;
    v.state.factorySection = null;
    v.state.eventPage = { id: row.id, review: i === 4 ? row.review : null };
    d.eventRows = [
      {
        ...row,
        spec,
        recent: [
          [
            "duplicate",
            1842,
            "14:32:09",
            "Already received. Original outcome was dispatched.",
            "318",
          ],
          ["dispatched", 1842, "14:32:04", "Foreman started a run.", "318"],
          [
            "rejected",
            1841,
            "13:58:27",
            "This Mac needs permission for this generation.",
          ],
          ["dispatched", 1840, "13:40:12", "Foreman started a run.", "317"],
        ].map(([status, id, time, detail, runId]) => ({
          status,
          deliveryId: "deploy-" + id,
          utc: "2026-12-21 " + time,
          detail,
          runId,
          generation: id === 1840 ? 6 : 7,
        })),
      },
    ];
  }
  cx.notify();
}
