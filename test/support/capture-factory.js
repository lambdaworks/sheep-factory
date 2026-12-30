// Only in the private Desktop home. Render the real editor with the example
// factory and synthetic decisions. No owner command is submitted.
import data from "./data.js";
import { ScrollHandle } from "gpui-base";
import { scroll } from "./views/source-editor.js";
import { editorReply } from "./views/factory-editor.js";
import { saveKey } from "./views/draft-save.js";
import { startPreview } from "./views/workflow.js";
import { control } from "./views/visual-editor.js";
import { setFieldFocus } from "./views/shared.js";
export const prefix = "F",
  count = 44;
export function frame(v, cx, i, target) {
  if (i === 34 || i === 58) {
    const pickerRows = v.workspaceWidth < 560 ? 1 : 0;
    const projectCounts =
      11 + pickerRows + v.factoryEdit.visual.form.checks.length;
    const dangerZone = projectCounts + 2;
    v.settingsScroll.scroll_to_item(i === 34 ? projectCounts : dangerZone);
    cx.notify();
    return;
  }
  v.settingsScroll = null;
  if (i === 4 && (target === "F34" || target === "F58")) {
    frame(v, cx, 4);
    v.settingsScroll = ScrollHandle.new();
    v.state.data.showActivity = target !== "F34";
    v.state.data.showProjectCounts = target === "F34";
    if (target === "F58")
      for (const id of ["lint", "typecheck", "build"])
        v.factoryEdit.visual.form.checks.push({ id, argv: ["npm", "run", id] });
    return;
  }
  if (i >= 59 && i <= 61) {
    frame(v, cx, 4);
    v.state.removal = {
      mode: i === 60 ? "delete" : "disconnect",
      review: {
        directory: "/Users/alex/Projects/reminders/.factory",
        files: data.draft.files.map((f) => f.path).sort(),
        blocked:
          i === 61
            ? "Finish or cancel active runs and resolve pending reviews before removing this factory."
            : "",
      },
    };
    return;
  }
  if (i === 44) {
    const scroll = v.modelScroll;
    if (scroll.content_size().height <= scroll.viewport_size().height)
      throw Error("Long model catalog does not scroll");
    scroll.scroll_to_item(v.state.catalog.models.length);
    cx.notify();
    return;
  }
  const longCatalog = i === 43;
  if (longCatalog) {
    i = 3;
    v.modelSearch.set_value("");
  }
  if (i === 41 || i === 42) {
    frame(v, cx, 3);
    v.modelSearch.set_value(i === 41 ? "gpt-5" : "mini");
    return;
  }
  // The private window can be in the background. Render the same focus
  // transitions as the native callbacks without taking the user's keyboard.
  if (i >= 35) {
    frame(v, cx, i === 40 ? 11 : 10);
    const s = v.state;
    const directory = "/Users/alex/Projects/reminders/.factory";
    const repo = {
      directory,
      changed: [],
      activeChanges: ["factory.yaml", "stages/implement.md"],
      deleted: [],
      revision: "6ba578de24",
      saved: "6ba578de24",
    };
    s.data.repository = repo;
    if (i === 40) return;
    const original = "Implement the requested change.";
    const disk = original + "\nCover offline retries in a regression test.";
    const draft =
      original + "\nInclude the verification command in the handoff.";
    Object.assign(s.factoryReview, {
      candidate: repo.saved,
      changes: [
        {
          path: "factory.yaml",
          kind: "Modified",
          patch:
            "--- a/factory.yaml\n+++ b/factory.yaml\n@@ -12,3 +12,3 @@\n x-herdr:\n-  maxAttempts: 3\n+  maxAttempts: 4\n   checks: [node-test]",
        },
        {
          path: "stages/implement.md",
          kind: "Modified",
          patch:
            "--- a/stages/implement.md\n+++ b/stages/implement.md\n@@ -1 +1,2 @@\n " +
            original +
            "\n+Include the verification command in the handoff.",
        },
      ],
      kind: i === 39 ? "disk" : "manual",
      repository: {
        directory,
        writes: i === 35 ? 2 : 0,
        canActivate: true,
        activation: [],
        conflicts:
          i === 38
            ? ["factory.yaml", "stages/implement.md", "stages/review.md"].map(
                (path) => ({
                  path,
                  original: "name: reminders\nmaxAttempts: 3",
                  draft: "name: reminders\nmaxAttempts: 3",
                  disk: "name: reminders\nmaxAttempts: 4",
                  canReplace: true,
                }),
              )
            : i === 36 || i === 37
              ? [
                  {
                    path: "stages/implement.md",
                    original,
                    disk: i === 37 ? null : disk,
                    draft,
                    canReplace: true,
                    combined: i === 37 ? null : disk + "\nVerify.",
                  },
                ]
              : [],
      },
    });
    return;
  }
  if (i === 33) {
    frame(v, cx, 20);
    const s = v.state,
      draft = JSON.parse(JSON.stringify(data.draft));
    const path = "factory.yaml";
    const yaml = draft.files.find((f) => f.path === path);
    draft.source = s.data.graph.revision = s.data.activeRevision;
    s.data.graph.stages[1].promptSource = "stages/implement.md";
    draft.token = "saved";
    draft.edits = [
      {
        path,
        content: yaml.content.replace(
          "      worker: foreman",
          "      worker: forema",
        ),
      },
    ];
    draft.diagnostic = {
      file: path,
      line: 22,
      field: "/blueprint/stages/scope/worker",
      message: "Reference an existing worker.",
    };
    delete draft.form;
    editorReply(v, cx, { command: "openFactoryDraft" }, draft);
    s.menu = "file-selector";
    cx.notify();
    return;
  }
  if (i === 30 || i === 31) {
    const file = v.factoryEdit.file;
    if (i === 30) file.hoverIssue = 10;
    else
      scroll(
        file,
        { max: file.layout.height - v.sourceSize.height },
        file.layout.height,
        cx,
      );
    cx.notify();
    return;
  }
  if (i >= 29) {
    frame(v, cx, 20);
    const d = v.factoryEdit,
      file = d.file;
    const valid = i === 32;
    const value = file.editor
      .value()
      .replace(
        "      to: implement",
        "      to: consolidate\n    consolidate:\n      worker: " +
          (valid ? "foreman" : "forema") +
          "\n      prompt: Summarize the evidence.\n      to: implement",
      );
    file.editor.set_value(
      value +
        "# End of pipeline\n# The owner can request rework, accept or discard.\n",
    );
    d.savedKey = saveKey(d);
    v.state.data.factoryDraft = { token: d.token, source: d.source };
    if (!valid)
      d.savedDiagnostic = d.diagnostic = {
        file: file.path,
        line: file.scope.offset + 10,
        field: "/blueprint/stages/consolidate/worker",
        message: "Reference an existing worker.",
      };
    if (valid) {
      const at = value.indexOf("foreman", value.indexOf("    consolidate:"));
      file.editor.set_selected_range({ start: at, end: at });
      file.focused = true;
    }
    cx.notify();
    return;
  }
  if (i === 26) {
    frame(v, cx, 4);
    const d = v.factoryEdit;
    d.visual.inputs.attempts.set_value("0");
    d.savedKey = saveKey(d);
    d.token = "saved";
    v.state.data.factoryDraft = { token: d.token, source: d.source };
    d.savedDiagnostic = d.diagnostic = {
      field: "/x-herdr/maxAttempts",
      message: "Use a positive integer.",
    };
    return;
  }
  if (i === 27 || i === 28) {
    if (v.factoryEdit.failure || v.factoryEdit.saving)
      throw Error("Unexpected save during field capture");
    const input = v.factoryEdit.visual.inputs.attempts;
    setFieldFocus(input, i === 27);
    cx.notify();
    return;
  }
  if (i === 22) {
    frame(v, cx, 1);
    startPreview(v, cx, control, "insert", 0);
    v.factoryEdit.visual.preview.name.set_value("Consolidate");
    return;
  }
  if (i >= 23 && i <= 25) {
    const { body } = v.factoryEdit.visual.preview;
    setFieldFocus(body, i !== 24);
    if (i === 25) body.set_value("Summarize the evidence for the builder.");
    cx.notify();
    return;
  }
  const s = v.state,
    { draft, ...d } = JSON.parse(JSON.stringify(data));
  const prior = "25910d3bd7",
    next = "48e926a70b",
    restored = i === 18;
  const worker = "workers/builder/worker.md",
    skill = "workers/builder/skills/retry/SKILL.md",
    prompt = "stages/implement.md";
  const stageText =
    "Implement the requested change. Include the exact verification command in the handoff.";
  const active = restored ? prior : next;
  const history = [
    {
      kind: "manual",
      previous: prior,
      revision: next,
      generation: 2,
      actor: "Owner",
      at: "2026-12-17",
      proposal: "review",
    },
  ];
  if (restored)
    history.unshift({
      kind: "restore",
      previous: next,
      revision: prior,
      generation: 3,
      actor: "Owner",
      at: "2026-12-18",
      proposal: "restore",
    });
  Object.assign(d, {
    root: "/tmp/reminders",
    projectId: draft.projectId,
    activeRevision: active,
    showProjectCounts: false,
    showActivity: true,
    generation: restored ? 3 : 2,
    revisions: [{ digest: next }, { digest: prior }],
    changes: [],
    scheduleCounts: [10, 11, 12, 18].includes(i)
      ? { total: 1, enabled: 0 }
      : null,
  });
  d.history = {
    activeRevision: active,
    generation: d.generation,
    history,
    latestImport: prior,
  };
  if ([19, 20, 21].includes(i))
    d.repository = {
      directory: d.root + "/.factory",
      changed: [],
      deleted: [],
      saved: active,
    };
  const source = [7, 8, 9, 20, 21].includes(i);
  const builder = [2, 3, 9, 14, 15].includes(i);
  const section =
    builder || i === 16
      ? "Workers"
      : [4, 5, 7, 8].includes(i)
        ? "Settings"
        : [6, 17].includes(i)
          ? "Skills"
          : "Workflow";
  const index = i === 1 ? 0 : i === 16 ? 2 : 1;
  Object.assign(s, {
    page: "Blueprint",
    editing: false,
    data: d,
    online: true,
    selected: null,
    source: null,
    revision: null,
    modelPicker: null,
    menu: null,
    factoryReview: null,
    worker: i === 16 ? "reviewer" : "builder",
    scoring: i === 5,
    stageIndex: index,
    visualIndex: source ? undefined : index,
    factorySection: section,
    requestedFile: i === 9 ? worker : i === 21 ? prompt : "factory.yaml",
    skill: i === 6 ? skill : "skills/retry/SKILL.md",
    catalog: {
      source: "bundled",
      models: ["gpt-6.2-sol", "gpt-5", "example-lite"].map((id) => ({
        id,
        levels: id === "example-lite" ? ["low"] : ["low", "medium", "high"],
      })),
    },
  });
  v.factoryEdit = null;
  if ([11, 13, 18].includes(i)) {
    s.page = "Revisions";
    if (i === 13) {
      s.revision = prior;
      Object.assign(d.graph, {
        revision: prior,
        source: "~/Projects/reminders/factory",
        sources: draft.files.map((f) => f.path),
      });
    }
  } else if (i === 10 || i === 12) {
    const restore = i === 12;
    const changes = [
      [worker, "reasoningLevel: medium", "reasoningLevel: high"],
      [
        skill,
        "Keep the first reminder.",
        "Keep the first reminder for each request ID.",
      ],
    ].map(([path, a, b]) => ({
      path,
      kind: "Modified",
      patch:
        "--- a/" +
        path +
        "\n+++ b/" +
        path +
        "\n@@ -4 +4 @@\n-" +
        (restore ? b : a) +
        "\n+" +
        (restore ? a : b),
    }));
    s.factoryReview = {
      base: active,
      generation: 2,
      candidate: restore ? prior : "072a42af42",
      kind: restore ? "restore" : "manual",
      repository: {
        directory: "~/Projects/reminders/.factory",
        writes: changes.length,
        canActivate: true,
        activation: [],
        conflicts: [],
      },
      changes,
    };
    s.editing = !restore;
    if (restore) s.page = "Revisions";
  } else {
    draft.source = active;
    const form = draft.form,
      vals = form.values;
    vals["0.prompt"] = "Identify affected paths and checks.";
    vals["0.outputs"] = "A brief plan for reproducing and verifying the issue.";
    if (!form.components) {
      vals["1.model"] = i === 14 ? "example-lite" : "gpt-6.2-sol";
      vals["1.reasoning"] = i === 3 ? "high" : i === 14 ? "medium" : "inherit";
      vals["1.instructions"] =
        "Keep the patch small. Preserve unrelated behavior and add tests where they help.\n\n## Verification\n\n- Record the command you ran and its result.\n- Call out any checks you could not run.";
    }
    if (longCatalog) {
      vals["1.model"] = "";
      vals["1.fallback"] = "inherit";
      vals["1.reasoning"] = "inherit";
      vals.reasoning = "high";
      s.catalog.models = [
        "gpt-6.3-astra",
        "gpt-6.2-sol",
        "gpt-6.2-astra",
        "gpt-6-astra",
        "gpt-6.1-sol",
        "gpt-5.5",
        "gpt-5.4",
        "gpt-5.3",
        "gpt-5.2",
        "gpt-5.1",
        "gpt-5",
      ].map((id) => ({ id, levels: ["low", "medium", "high", "xhigh"] }));
    }
    vals["2.instructions"] =
      "Inspect the candidate independently. Verify blocking defects and cite evidence. Return findings in severity order.\n\n## Checks\n\n- Compare the patch with the acceptance criteria.\n- Identify missing evidence.";
    form.skills.push({
      name: "evidence-map",
      worker: "",
      body: "Map each criterion to its evidence.",
    });
    const file = builder
      ? worker
      : i === 6
        ? skill
        : i === 17
          ? s.skill
          : i >= 19
            ? prompt
            : "factory.yaml";
    if (![1, 4, 5, 16].includes(i)) {
      draft.token = "saved";
      const before = draft.files.find((f) => f.path === file).content;
      const content = builder
        ? before.replace(
            "workerRole: implement",
            "workerRole: implement\nharness:\n  type: codex\n  model: gpt-6.2-sol\n  reasoningLevel: high",
          )
        : i >= 19
          ? stageText + "\n"
          : i === 6 || i === 17
            ? before + "Verify the original request ID.\n"
            : before.replace(
                "maxAttempts: 3",
                "maxAttempts: " + (i === 8 ? 0 : 4),
              );
      draft.edits = [{ path: file, content }];
      if (i >= 19) vals["1.prompt"] = stageText;
    }
    editorReply(v, cx, { command: "openFactoryDraft" }, draft);
    if (i === 8)
      v.factoryEdit.diagnostic = v.factoryEdit.savedDiagnostic = {
        file: "factory.yaml",
        line: 14,
        message: "Use a positive integer.",
      };
    if (i === 3) s.modelPicker = v.factoryEdit.visual.inputs["1.model"];
    if (i === 15) d.factoryDraft = { token: "other" };
    if (v.factoryEdit.savedKey !== saveKey(v.factoryEdit))
      throw Error("Unexpected unsaved edits");
  }
  cx.notify();
}
