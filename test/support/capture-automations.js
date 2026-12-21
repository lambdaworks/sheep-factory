import { prepareAutomation } from "./views/automations.js";
import data from "./data.js";
import { editorReply } from "./views/factory-editor.js";
import { input } from "./views/automation-forms.js";

export const prefix = "T",
  count = 11;
export function frame(v, cx, i) {
  const draft = JSON.parse(JSON.stringify(data.draft));
  const empty = i >= 10;
  const path = empty
    ? "automations/do-something/automation.md"
    : "automations/nightly-review/automation.md";
  const content = empty
    ? "---\ndisplayName: Do something\nenabled: true\ntriggers: []\n---\n\n"
    : "---\ndisplayName: Nightly review\nenabled: true\n" +
      (i === 9 ? "worker: builder\nstage: review\n" : "") +
      'triggers:\n  - provider: schedule\n    event: cron_fired\n    schedule:\n      cron: "0 2 * * 1-5"\n---\n\nReview recent changes for regressions and propose a focused fix.\n';
  if (i >= 3) draft.edits.push({ path, content });
  if (i >= 4) draft.token = "saved";
  const source = i === 8 || i === 9;
  const panel =
    i === 2
      ? {
          kind: "New automation",
          name: input("nightly-review"),
          label: input("Nightly review"),
        }
      : i === 5
        ? { kind: "Edit trigger", index: 0 }
        : i === 6
          ? {
              kind: "Add trigger",
              index: 1,
              triggerKind: "Custom event",
              custom: input("deployment.failed"),
              filters: [
                { key: input("branch"), value: input("main"), original: "" },
              ],
            }
          : i === 7
            ? { kind: "Worker overrides" }
            : null;
  Object.assign(v.state, {
    data: { ...data, activeRevision: draft.source, projectId: draft.projectId },
    page: "Blueprint",
    online: true,
    editing: true,
    factorySection: "Automations",
    requestedFile: source ? path : "factory.yaml",
    visualIndex: undefined,
  });
  if (empty)
    draft.diagnostic = {
      file: path,
      field: "/triggers",
      code: "invalid",
      message: "Add at least one schedule or event.",
    };
  if (i === 10)
    v.state.data.repository = {
      directory: "/Users/example/Projects/reminders/.factory",
      changed: ["factory.yaml"],
      deleted: [],
      activeChanges: [],
    };
  editorReply(v, cx, { command: "openFactoryDraft" }, draft);
  v.factoryEdit.automation = { path: i >= 4 ? path : null, source, panel };
  prepareAutomation(v);
  cx.notify();
}
