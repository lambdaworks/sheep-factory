// Copied into the private mod by panel-screenshots.ts. Use the real controller,
// bridge and native views. Only the user actions and fixture project are scripted.
import Factory from "./controller.js";
import { fixture, limit } from "./journey.js";
import { appHome, checking, readTextFile, writeTextFile } from "herdr";
import { InputState, TextareaState } from "gpui-base";
import { queueCompletion, dismissCompletion } from "./views/autocomplete.js";
import { addSkill } from "./views/visual-editor.js";
import { showPane, startPreview, workflowPreview } from "./views/workflow.js";

function input(_v, value, large, placeholder) {
  return large
    ? TextareaState.new({ value, rows: 3, placeholder })
    : InputState.new({ value, placeholder });
}

function journey(v) {
  const state = v.state;
  let yaml;
  const editor = () => v.factoryEdit.visual;
  const preview = (cx, kind, name, body) => {
    startPreview(v, cx, input, kind, editor().index);
    editor().preview.name.set_value(name);
    editor().preview.body.set_value(body);
  };
  const previewFolder = (cx, folder) => {
    v.setup(cx, "import");
    v.submit(cx, {
      command: "previewImport",
      directory: appHome() + "/" + folder,
    });
  };
  const openImport = (cx) => {
    v.setupTransition = "Source";
    const { directory, revision } = state.importPreview;
    v.submit(cx, { command: "import", directory, revision });
  };
  // Each action runs only after Herdr has saved the named screen.
  return {
    D04: (cx) => {
      if (
        state.data.discovered?.[0] !== state.data.root + "/.factory" ||
        state.data.revisions.length
      )
        throw Error("Expected a discovered factory");
      v.setup(cx, "new");
    },
    A01: () => {
      state.moreSetup = true;
    },
    C01: (cx) => {
      state.moreSetup = false;
      v.setup(cx, "demo");
    },
    C03: (cx) => {
      v.setup(cx, "import");
      v.submit(cx, { command: "previewImport", directory: fixture });
    },
    C02: (cx) => {
      if (!state.importPreview) throw Error("Missing import preview");
      previewFolder(cx, "warning");
    },
    C02a: (cx) => previewFolder(cx, "unsupported"),
    C02b: openImport,
    A02f: (cx) => previewFolder(cx, "unresolved"),
    C02c: openImport,
    A02g: (cx) => previewFolder(cx, "reminders/ops/factory"),
    D01a: (cx) => {
      if (!state.importPreview?.empty)
        throw Error("Expected an empty directory");
      v.starter.destination = state.importPreview.directory;
      v.setup(cx, null);
    },
    D02: (cx) => {
      v.setupTransition = "Workflow";
      v.createFactory(cx);
    },
    A02: (cx) => showPane(v, cx, "rework", editor().form.stages.length),
    A02a: (cx) => {
      showPane(v, cx, null, 1);
      v.showYaml(cx);
    },
    A02b: (cx) => {
      const file = v.factoryEdit.file;
      const at =
        file.editor.value().indexOf("worker: builder") + "worker: bu".length;
      file.editor.focus();
      file.editor.set_selected_range({ start: at, end: at });
      queueCompletion(v, file, cx);
    },
    A02e: (cx) => {
      const file = v.factoryEdit.file;
      if (!file.completion) throw Error("Missing suggestions");
      dismissCompletion(file, cx);
      v.editFactory(cx, "stages/implement.md");
    },
    A02c: (cx) => v.factoryAction(cx, "review"),
    A03: (cx) => {
      if (!state.factoryReview || state.factoryReview.changes.length)
        throw Error("Expected a pristine starter review");
      state.factoryReview = null;
      v.editFactory(cx, "factory.yaml");
      const file = v.factoryEdit.file.editor;
      yaml = file.value();
      const invalid = yaml.replace("worker: builder", "worker: buildr");
      file.set_value(invalid);
      const at = invalid.indexOf("buildr") + "buildr".length;
      file.set_selected_range({ start: at, end: at });
      v.factoryEdit.file.centerStage = true;
      v.factoryAction(cx, "save");
    },
    A02d: (cx) => {
      v.factoryEdit.file.editor.set_value(yaml);
      v.editFactory(cx, null, 1);
    },
    L04a: (cx) =>
      preview(
        cx,
        "insert",
        "Verify",
        "Match each acceptance criterion to a test result. Flag any gaps for the reviewer.",
      ),
    L04b: (cx) => v.factoryAction(cx, "workflow", workflowPreview(editor())),
    L04c: (cx) => {
      if (editor().added !== "verify") throw Error("Verify was not inserted");
      v.factoryAction(cx, "changes");
    },
    L04d: (cx) => {
      if (!editor().diff?.length) throw Error("Missing workflow diff");
      showPane(v, cx, null);
      editor().menu = true;
    },
    L04e: (cx) =>
      preview(
        cx,
        "create",
        "Verifier",
        "Read the results and report any gaps.",
      ),
    L04f: (cx) => showPane(v, cx, "worker"),
    L04g: (cx) => {
      showPane(v, cx, "skills");
      addSkill(
        v,
        cx,
        "",
        "retry",
        "Check that repeated requests create only one reminder.",
      );
      addSkill(
        v,
        cx,
        "foreman",
        "evidence-map",
        "Match each acceptance criterion to a test result.",
      );
      for (const skill of editor().skills) skill.expanded = false;
      v.factoryAction(cx, "save");
    },
    L04h: () => {
      const skill = editor().skills.find((s) => !s.worker);
      editor().preview = {
        kind: "override",
        worker: "foreman",
        name: skill.name.value(),
        body: input(v, skill.body.value(), true),
      };
    },
    L04i: (cx) => {
      showPane(v, cx, "shared");
      editor().skills.find((s) => !s.worker).expanded = true;
    },
    L04j: (cx) => v.factoryAction(cx, "review"),
    "A03-edited": (cx) => {
      if (!state.factoryReview?.changes.length)
        throw Error("Missing setup changes");
      v.factoryAction(cx, "activate");
    },
    A04: (cx) => {
      if (!state.justBound || state.page !== "Work")
        throw Error("Expected the newly bound project");
      v.navigate(cx, "Blueprint");
    },
    F19: (cx) => {
      editor().inputs["1.prompt"].set_value(
        "Implement the requested change. Verify retries and cite the checks you ran.",
      );
      v.factoryAction(cx, "save");
    },
    "F19-edited": (cx) => v.showYaml(cx),
    F20: (cx) => {
      if (v.factoryEdit.visual || !v.factoryEdit.file?.editor)
        throw Error("Missing YAML editor");
      v.editFactory(cx, "stages/implement.md");
    },
    F21: (cx) => {
      if (
        v.factoryEdit.file.path !== "stages/implement.md" ||
        !v.factoryEdit.file.editor.value().includes("Verify retries")
      )
        throw Error("Missing edited Build prompt");
      state.fullSource = true;
      v.editFactory(cx, "factory.yaml");
      const source = v.factoryEdit.file.editor;
      yaml = source.value();
      const invalid = yaml
        .replace("maxAttempts: 3", "maxAttempts: 0")
        .replace("shadowThreshold: 8.8", "shadowThreshold: 12");
      source.set_value(invalid);
      source.set_selected_range({ start: invalid.length, end: invalid.length });
      source.focus();
      v.factoryAction(cx, "save");
    },
    "F20-errors": (cx) => {
      if (v.factoryEdit.file.issues?.length !== 2)
        throw Error("Expected two YAML errors");
      const source = v.factoryEdit.file.editor;
      const invalid = yaml.replace(
        "    implement:\n",
        "    consider:\n      worker: foreman\n    implement:\n",
      );
      const start = invalid.indexOf("    consider:");
      source.set_value(invalid);
      source.set_selected_range({ start, end: invalid.indexOf("\n", start) });
      source.focus();
      v.factoryAction(cx, "save");
    },
    "F20-stage-errors": (cx) => {
      const issues = v.factoryEdit.file.issues;
      if (issues?.length !== 2 || issues[0].line !== issues[1].line)
        throw Error("Expected two errors on the same stage");
      v.factoryEdit.file.editor.set_value(yaml);
      v.factoryAction(cx, "save");
    },
  };
}

export default class Capture extends Factory {
  render(cx) {
    try {
      // Inspect every frame, including those skipped by the screenshot timer.
      if (this.setupTransition) {
        const { page, editing } = this.state;
        const ready =
          editing &&
          (this.setupTransition === "Workflow"
            ? this.factoryEdit?.visual
            : this.factoryEdit?.file && !this.factoryEdit.visual);
        if (ready) this.setupTransition = null;
        else if (page !== "Setup" || !this.starter)
          this.renderError =
            "Setup flashed " + page + " before " + this.setupTransition;
      }
      const root = super.render(cx);
      this.rendered = true;
      return root;
    } catch (error) {
      // The native host can keep showing the previous frame on render errors.
      this.renderError = String(error);
      throw error;
    }
  }
  init(props, cx) {
    super.init(props, cx);
    if (checking()) return;
    const frames = Object.entries(journey(this));
    let index = 0,
      prepared = false,
      ready = false,
      busy = false,
      stopped = false;
    cx.timer.every(60, (cx) => {
      const s = this.state,
        draft = this.factoryEdit;
      if (
        stopped ||
        busy ||
        s.pending ||
        s.loading ||
        draft?.saving ||
        draft?.validating
      )
        return;
      busy = true;
      cx.spawn(async (cx) => {
        try {
          const [name, advance] = index < limit ? frames[index] : ["done"];
          const failure =
            this.renderError || s.error || s.notice || draft?.failure;
          if (name === "A02d") {
            if (draft?.diagnostic?.message !== "Reference an existing worker.")
              throw Error("Missing worker diagnostic");
          } else if (name === "F20-errors") {
            if (draft?.diagnostic?.field !== "/x-herdr/maxAttempts")
              throw Error("Missing validation error");
          } else if (name === "F20-stage-errors") {
            if (
              draft?.diagnostic?.field !== "/blueprint/stages/consider/prompt"
            )
              throw Error(
                "Missing stage prompt error " + draft?.diagnostic?.field,
              );
          } else if (name === "A02f" || name === "A02g") {
            if (
              draft?.diagnostic?.code !==
                (name === "A02f" ? "unsupported" : "unresolved") ||
              !s.fullSource
            )
              throw Error("Expected a blocked import in workflow Source");
          } else if (
            (name !== "done" || limit === frames.length) &&
            s.editing &&
            draft?.diagnostic
          )
            throw Error(draft.diagnostic.message);
          if (failure) throw Error(failure);
          if (
            !s.data ||
            (!index && (!this.starter || s.catalog?.source === "loading"))
          )
            return;
          const marker = appHome() + "/frame-" + index;
          if (!prepared) {
            prepared = true;
            this.rendered = false;
            cx.notify();
            if (name === "L04a") {
              showPane(this, cx, null, 1);
              draft.visual.hover = 1;
            }
            return;
          }
          if (
            !this.rendered ||
            draft?.file?.suggestTimer ||
            draft?.file?.pendingCheck
          )
            return;
          if (!ready) {
            if (!index)
              await writeTextFile(
                appHome() + "/viewport",
                String(window.viewport_size().width),
                null,
              );
            if (name === "done")
              await writeTextFile(
                appHome() + "/panel-size",
                this.panelWidth + "x" + this.panelHeight,
                null,
              );
            await writeTextFile(marker, name, null);
            ready = true;
            stopped = name === "done";
          } else if ((await readTextFile(marker + ".saved")) === name) {
            if (index + 1 < limit || limit === frames.length) advance(cx);
            cx.notify();
            prepared = false;
            ready = false;
            index++;
          }
        } catch (error) {
          stopped = true;
          await writeTextFile(appHome() + "/failure", String(error), null);
        } finally {
          busy = false;
        }
      });
    });
  }
}
