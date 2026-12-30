import { mcpPage } from "./mcp.js";
import { dangerZone } from "./removal.js";
import { sharedImports } from "./imports.js";
import { runnerSettings } from "./execution.js";
import { gateEditor } from "./gates.js";
import { routeEditor } from "./routes.js";
import { workerView, skillView, removeWorkerView } from "./worker.js";
import { sectionOf, factoryDestination } from "./factory-navigation.js";
import {
  title,
  link,
  rule,
  split,
  stackFields,
  label,
  icon,
  attemptsField,
} from "./workflow-ui.js";
import { modelField, modelSummary } from "./model-picker.js";
import { effectiveSettings, modelIssue } from "./model-checks.js";
import { InputState, TextareaState } from "gpui-base";
import { theme } from "herdr";
import {
  button,
  field,
  note,
  row,
  section,
  stack,
  text,
  notice,
  trackField,
} from "./shared.js";
import { buildTitle, stageTitle } from "../model.js";
import {
  diagram,
  previewPane,
  stagePane,
  startPreview,
  workerUsage,
  showPane,
} from "./workflow.js";

const multi = (key) =>
  /inputs$|instructions$|outputs$|prompt$|^gate$|^rubric$/.test(key);

function changed(v, cx) {
  const d = v.factoryEdit;
  if (!d) return;
  d.status = "";
  d.diagnostic = null;
  d.confirm = false;
  v.state.notice = "";
  cx.notify();
}

export function control(v, value, large = false, placeholder = "") {
  const state = large
    ? TextareaState.new({ value, rows: 3, placeholder })
    : InputState.new({ value, placeholder });
  state.on("change", (_event, cx) => changed(v, cx));
  return state;
}

function skillState(v, worker, name, body, fresh = false) {
  return {
    worker,
    name: control(v, name, false, "e.g. retries"),
    body: control(v, body, true, "What should the worker do?"),
    original: body,
    fresh,
    expanded: fresh,
  };
}

export function visualState(v, form, index, pending) {
  const inputs = {};
  for (const [key, value] of Object.entries(form.values)) {
    inputs[key] = control(
      v,
      pending?.changes[key] ?? value,
      multi(key),
      key === "model"
        ? "Codex default"
        : key.endsWith(".model")
          ? "Model ID"
          : key === "threshold"
            ? "Off"
            : "",
    );
    if (key === "attempts")
      trackField(inputs[key], pending?.changes[key] !== undefined);
  }
  const skills = form.skills.map((skill) =>
    skillState(v, skill.worker, skill.name, skill.body),
  );
  for (const change of pending?.skills ?? []) {
    if (change.fresh)
      skills.push(skillState(v, change.worker, change.name, change.body, true));
    else {
      const skill = skills.find(
        (item) =>
          item.worker === change.worker && item.name.value() === change.name,
      );
      skill.expanded = true;
      if (change.body === null) skill.remove = true;
      else skill.body.set_value(change.body);
    }
  }
  if (form.stages?.length && index > form.stages.length + 1) index = 0;
  const invalidSkill = pending?.diagnostic && pending.skills?.[0];
  const pane = invalidSkill
    ? invalidSkill.worker
      ? "skills"
      : "shared"
    : pending?.diagnostic &&
        Object.keys(pending.changes).some(
          (key) => key.endsWith(".instructions") || key.endsWith(".model"),
        )
      ? "worker"
      : null;
  return {
    form,
    index,
    pane,
    inputs,
    skills,
  };
}

export function visualChanges(editor) {
  const changes = {};
  const skills = [];
  if (editor) {
    for (const [key, input] of Object.entries(editor.inputs)) {
      const value = input.value();
      if (value !== editor.form.values[key]) changes[key] = value;
    }
    for (const skill of editor.skills) {
      if (skill.fresh && skill.remove) continue;
      const body = skill.remove ? null : skill.body.value();
      if (skill.fresh || body !== skill.original)
        skills.push({
          name: skill.name.value().trim(),
          worker: skill.worker,
          fresh: skill.fresh,
          body,
        });
    }
  }
  return { changes, skills };
}

export function visualDirty(editor) {
  const { changes, skills } = visualChanges(editor);
  return !!(skills.length || Object.keys(changes).length);
}

export function addSkill(v, cx, worker, name = "", body = "") {
  const editor = v.factoryEdit.visual;
  editor.skills.push(skillState(v, worker, name, body, true));
  changed(v, cx);
}

function skillList(v, worker) {
  const editor = v.factoryEdit.visual;
  const shared = !worker;
  const list = stack().gap(12);
  const add = button(
    "visual-add-skill",
    shared ? "+ Add shared skill" : "+ Add skill",
    (cx) => addSkill(v, cx, worker),
    "link",
    v.state.pending,
  ).text_color(theme().accent);
  list.child(
    row()
      .justify_between()
      .child(text(shared ? "Shared skills" : "Worker skills").font_semibold())
      .child(add),
  );
  const visible = editor.skills
    .filter((skill) => skill.worker === worker || (!shared && !skill.worker))
    .sort((a, b) => Number(!!b.worker) - Number(!!a.worker));
  if (!shared && !visible.some((s) => s.worker))
    list.child(note("No skills specific to this worker."));
  const duplicate = (skill, who) =>
    editor.skills.find(
      (other) =>
        other !== skill &&
        other.worker === who &&
        !other.remove &&
        other.name.value() === skill.name.value(),
    );
  const defaults = () =>
    row()
      .justify_between()
      .child(text("Shared skills").font_medium())
      .child(
        link(
          "shared-skills",
          "Factory defaults",
          (cx) => showPane(v, cx, "shared"),
          "settings",
          v.state.pending,
        ),
      );
  for (const [i, skill] of visible.entries()) {
    const local = !!skill.worker;
    const override = local && duplicate(skill, "");
    const hidden = !shared && !local && duplicate(skill, worker);
    if (!shared && !local && (i === 0 || visible[i - 1].worker))
      list.child(rule()).child(defaults());
    const label = skill.remove
      ? "Will remove"
      : hidden
        ? "Overridden here"
        : override
          ? "Worker override"
          : local
            ? displayName(worker) + " only"
            : shared
              ? "Shared"
              : "Inherited from factory defaults";
    const actions = row();
    const disabled = v.state.pending;
    const line = row()
      .justify_between()
      .child(
        stack()
          .gap(2)
          .flex_1()
          .child(text(skill.name.value() || "New skill").font_family("Menlo"))
          .child(note(label)),
      );
    const btn = (id, title, click, style = "") =>
      button("visual-skill-" + i + id, title, click, style, disabled);
    if (!skill.remove) {
      if (shared || local)
        actions.child(
          btn("toggle", skill.expanded ? "Done" : "Edit", (cx) => {
            skill.expanded = !skill.expanded;
            cx.notify();
          }),
        );
      if (
        !shared &&
        !local &&
        !hidden &&
        skill.name.value() &&
        !visible.some(
          (s) => s.worker && s.remove && s.name.value() === skill.name.value(),
        )
      )
        actions.child(
          btn("override", "Override", (cx) => {
            editor.preview = {
              kind: "override",
              worker,
              name: skill.name.value(),
              body: control(v, skill.body.value(), true),
            };
            cx.notify();
          }),
        );
    }
    if ((shared || local) && (skill.expanded || skill.remove))
      actions.child(
        btn(
          "remove",
          skill.remove
            ? "Undo"
            : override
              ? "Use shared"
              : skill.fresh
                ? "Cancel"
                : "Remove",
          (cx) => {
            if (skill.fresh)
              editor.skills.splice(editor.skills.indexOf(skill), 1);
            else skill.remove = !skill.remove;
            changed(v, cx);
          },
          skill.remove ? "" : "danger",
        ),
      );
    list.child(line.child(actions));
    if ((!shared && !local) || !skill.expanded || skill.remove) continue;
    if (skill.fresh && !skill.fixedName)
      list.child(field("Skill name", skill.name));
    list.child(field("Skill instructions", skill.body, true, 74));
    if (!skill.fresh)
      list.child(
        row().child(
          button(
            "skill-file-" + i,
            "Skill file",
            (cx) =>
              v.editFactory(
                cx,
                (skill.worker ? "workers/" + skill.worker + "/" : "") +
                  "skills/" +
                  skill.name.value() +
                  "/SKILL.md",
              ),
            "link",
            disabled,
          ),
        ),
      );
    if (!local) {
      const inherits = (editor.form.workers ?? [])
        .filter((w) => !duplicate(skill, w.name))
        .map((w) => displayName(w.name));
      list.child(
        note(
          "Inherited by " +
            (inherits.join(", ") || "no workers") +
            ". " +
            (editor.form.workers ?? [])
              .filter((w) => duplicate(skill, w.name))
              .map((w) => displayName(w.name) + " keeps its own version.")
              .join(" "),
        ),
      );
    }
    if (skill.fresh && override)
      list.child(
        note(
          "Override for " +
            displayName(worker) +
            " only. The shared instructions stay unchanged.",
        ),
      );
  }
  if (!shared && !visible.some((s) => !s.worker))
    list.child(rule()).child(defaults());
  if (!visible.length)
    list.child(
      note(
        shared ? "Shared skills apply across stages." : "No skills assigned.",
      ),
    );
  if (!shared && visible.some((s) => !s.worker))
    list.child(note("Overrides apply only to " + displayName(worker) + "."));
  return list;
}

import { harnessFields } from "./harnesses.js";
function modelSettings(v, prefix, width) {
  const { inputs } = v.factoryEdit.visual;
  return modelField(
    v,
    !prefix && v.state.data.activeRevision
      ? "Default model & thinking"
      : "Model & thinking",
    inputs[prefix + "model"],
    effectiveSettings(inputs, prefix),
    {
      ...(v.state.data.activeRevision
        ? {
            width:
              prefix && !stackFields(v)
                ? Math.min(
                    450,
                    Math.max(200, ((v.workspaceWidth ?? 632) - 62) / 2),
                  )
                : Math.min((v.workspaceWidth ?? 632) - 44, 256),
            workerProfile: !!prefix,
          }
        : width
          ? { width, workerProfile: true, inline: true }
          : {}),
      reasoning: inputs[prefix + "reasoning"],
      fallback: inputs[prefix + "fallback"],
      defaults:
        prefix &&
        effectiveSettings(inputs, prefix).harness ===
          effectiveSettings(inputs, "").harness
          ? effectiveSettings(inputs, "")
          : null,
    },
  );
}

export function workerDialog(v) {
  const dialog = stack()
    .w(Math.min(468, (v.panelWidth ?? 820) - 32))
    .id("worker-removal")
    .gap(16)
    .p(22)
    .rounded(12)
    .bg(theme().surface)
    .border_1()
    .border_color(theme().border)
    .shadow_lg();
  if ((v.panelHeight ?? 700) < 470) dialog.max_h("90%").overflow_y_scrollbar();
  removeWorkerView(v, dialog, (cx) =>
    startPreview(v, cx, control, "newWorker", 0),
  );
  return stack()
    .absolute()
    .inset_0()
    .items_center()
    .justify_center()
    .bg("#030509be")
    .on_mouse_down("left", (_, cx) => cx.stop_propagation())
    .child(dialog);
}

export function visualEditor(v, body) {
  const editor = v.factoryEdit.visual;
  if (v.state.data.activeRevision) {
    if (editor.preview?.kind === "newWorker")
      return previewPane(v, body, control);
    const section = sectionOf(v);
    if (section === "Workers")
      return workerView(v, body, modelSettings, addSkill, (prefix) => {
        if (v.state.catalog?.source !== "bundled") return;
        const issue = modelIssue(
          v.state.catalog,
          effectiveSettings(editor.inputs, prefix),
        );
        return issue ? notice(issue, "warning") : null;
      });
    if (section === "Skills") return skillView(v, body, addSkill, changed);
    if (section === "MCP servers") return mcpPage(v, body);
    if (section === "Settings")
      return v.state.importSettings
        ? sharedImports(v, body, control)
        : v.state.runnerSettings
          ? runnerSettings(v, body)
          : workflowPane(v, body);
  }
  if (editor.preview?.kind === "gates")
    return gateEditor(v, body, control, showPane);
  if (editor.preview?.kind === "routes")
    return routeEditor(v, body, control, showPane);
  const nav = diagram(v, control);
  const configured = !!v.state.data.activeRevision;
  const wide = configured && v.workspaceWidth >= 1080;
  const roomy = wide && v.panelHeight >= 800;
  const pane = stack()
    .flex_1()
    .gap(roomy ? 22 : configured ? 14 : 13);
  if (editor.preview) {
    if (v.panelHeight < 680) pane.gap(9);
    else
      pane.min_h(
        v.state.data.activeRevision && editor.preview.kind === "insert"
          ? 456
          : 405,
      );
  }
  if (editor.preview?.kind === "override") {
    const p = editor.preview;
    const back = (cx) => showPane(v, cx, "skills");
    pane
      .child(
        row()
          .justify_between()
          .child(title("Override skill"))
          .child(button("back-skills", "← Back to skills", back, "link")),
      )
      .child(
        row()
          .justify_between()
          .child(text(p.name).font_family("Menlo"))
          .child(label(displayName(p.worker) + " only")),
      )
      .child(field("Skill instructions", p.body, true, 80))
      .child(
        note(
          "Used by " +
            workerUsage(editor.form, p.worker) +
            ". Other workers keep their current instructions.",
        ),
      )
      .child(stack().flex_1())
      .child(rule())
      .child(
        row()
          .justify_end()
          .child(button("cancel-override", "Cancel", back, "link"))
          .child(
            button(
              "save-override",
              "Save override",
              (cx) => {
                addSkill(v, cx, p.worker, p.name, p.body.value());
                editor.skills.at(-1).expanded = false;
                editor.skills.at(-1).fixedName = true;
                back(cx);
              },
              "primary",
              !p.body.value().trim() || v.state.pending,
            ),
          ),
      );
  } else if (editor.preview) previewPane(v, pane, control);
  else workflowPane(v, pane);
  const formFirst =
    (v.narrow || v.compactWorkflow) && (editor.preview || editor.pane);
  if (configured && !v.narrow && !v.compactWorkflow) {
    if (wide) nav.w(272);
    return body.child(
      row()
        .flex_nowrap()
        .items_stretch()
        .justify_center()
        .gap(wide ? 36 : 20)
        .child(nav)
        .child(pane.max_w(720)),
    );
  }
  body.child(formFirst ? split(v, pane, nav) : split(v, nav, pane));
}
const displayName = (name) => name[0].toUpperCase() + name.slice(1);

function projectSetting(v, command, title, description, enabled) {
  const s = v.state;
  const locked =
    !s.online ||
    s.pending ||
    s.loading ||
    v.factoryEdit.validating ||
    v.factoryEdit.saving;
  const t = theme();
  const choice = row()
    .flex_nowrap()
    .gap(2)
    .p(3)
    .rounded(8)
    .border_1()
    .border_color(t.input)
    .bg(t.chrome);
  for (const [value, name] of [
    ["off", "Off"],
    ["on", "On"],
  ]) {
    const selected = enabled === (value === "on");
    choice.child(
      button(
        "project-" + command + "-" + value,
        name,
        (cx) => {
          if (!selected) v.submit(cx, { command, value });
        },
        selected ? "selected" : "tab",
        !!locked,
      )
        .h(28)
        .selected(selected)
        .accessibility_label(title + ", " + name),
    );
  }
  return row()
    .flex_nowrap()
    .gap(16)
    .child(
      stack()
        .gap(5)
        .flex_1()
        .child(text(title).font_medium())
        .child(note(description)),
    )
    .child(choice);
}

function workflowPane(v, body) {
  const { index, form, inputs } = v.factoryEdit.visual;
  const input = (title, key) => field(title, inputs[key], multi(key));
  const fileLink = (id, caption, file) =>
    link(
      "visual-source-" + id,
      caption,
      (cx) => v.editFactory(cx, file),
      "file",
      v.state.pending,
    );
  const checks = () => {
    for (const check of form.checks ?? [])
      body.child(
        note(
          "Required independent check · " +
            check.id +
            " · " +
            check.argv.join(" "),
        ),
      );
  };
  const e = v.factoryEdit.visual;
  const open = (name, label, pane) =>
    button(
      name,
      label,
      (cx) => showPane(v, cx, pane),
      "link",
      v.state.pending,
    ).text_color(theme().accent);
  if (e.pane === "rework") {
    body
      .child(
        row()
          .justify_between()
          .child(title("Rework"))
          .child(
            text(
              "DECISION  →  " + buildTitle(form).toUpperCase(),
              theme().accent,
              11,
            ).font_family("Menlo"),
          ),
      )
      .child(
        stack()
          .gap(4)
          .child(title("When you request changes", 16))
          .child(
            label(
              "Your feedback goes to the builder. The next attempt runs the checks and returns to independent review.",
            ),
          ),
      )
      .child(field("Decision prompt", inputs.gate, true, 60))
      .child(attemptsField(inputs.attempts, true))
      .child(rule())
      .child(
        row()
          .child(icon("lock"))
          .child(
            label(
              "Only you can accept a patch. If attempts run out, the task waits for your decision.",
            ).flex_1(),
          ),
      );
    return;
  }
  if (e.pane === "shared" && index < form.stages.length) {
    body
      .child(
        row()
          .justify_between()
          .child(title("Factory defaults"))
          .child(open("back-skills", "← Back to skills", "skills")),
      )
      .child(skillList(v, ""));
    return;
  }
  if (index === form.stages.length + 1) {
    if (v.state.data.activeRevision) {
      body
        .gap(14)
        .child(note("factory.yaml").font_family("Menlo").h(32))
        .child(rule())
        .child(input("Factory name", "name"))
        .child(harnessFields(v, "", modelSettings))
        .child(attemptsField(inputs.attempts));
      checks();
      body
        .child(
          row().child(
            button(
              "import",
              "Import factory…",
              (cx) => v.chooseFactory(cx),
              "",
              v.state.pending || !v.state.online,
            ),
          ),
        )
        .child(rule())
        .child(
          row().child(
            link(
              "shared-skills",
              "Manage shared skills  ↗",
              (cx) => factoryDestination(v, cx, "Skills"),
              "skills",
              v.state.pending,
            ),
          ),
        )
        .child(rule())
        .child(
          projectSetting(
            v,
            "activity",
            "Activity & notifications",
            "Show badges in Herdr Spaces on this Mac. Alerts include the task title when you need to respond.",
            v.state.data.showActivity,
          ),
        )
        .child(rule())
        .child(
          projectSetting(
            v,
            "counts",
            "Project counts on this Mac",
            "Show totals in the project switcher and compare defect counts across projects.",
            v.state.data.showProjectCounts,
          ),
        )
        .child(rule())
        .child(dangerZone(v));
      return;
    }
    body.child(
      row()
        .justify_between()
        .child(title("Factory defaults"))
        .child(
          link(
            "scoring-settings",
            "Owner & scoring",
            (cx) => showPane(v, cx, null, form.stages.length),
            "settings",
          ),
        ),
    );
    body.child(
      section("FACTORY DEFAULTS")
        .child(input("Factory name", "name"))
        .child(harnessFields(v, "", modelSettings))
        .child(attemptsField(inputs.attempts))
        .child(note("The independent node-test check is required.")),
    );
    checks();
    modelSummary(v, body, {
      stages: form.stages.map((stage, i) => ({
        name: stage.name,
        ...effectiveSettings(inputs, workerPrefix(form, stage)),
      })),
      scorer: form.scorer && { model: inputs.scorerModel.value() },
    });
    body.child(skillList(v, ""));
    body.child(
      row().child(
        button(
          "import",
          "Import factory…",
          (cx) => v.chooseFactory(cx),
          "",
          v.state.pending || !v.state.online,
        ),
      ),
    );
    return;
  }
  if (index === form.stages.length && v.state.data.activeRevision) {
    body
      .gap(12)
      .child(
        note(
          form.scorer
            ? "factory.yaml  ·  " + form.scorer.split("/").pop()
            : "factory.yaml",
        )
          .font_family("Menlo")
          .h(32),
      )
      .child(rule());
    const group = (name) => section(name).p(10).gap(6);
    const pair = () =>
      v.narrow ? stack() : row().gap(12).items_start().flex_nowrap();
    const owner = group("OWNER DECISION")
      .child(field("Decision prompt", inputs.gate, true, 52))
      .child(
        row()
          .justify_between()
          .child(
            note(
              "Only the owner can accept. Rework returns to " +
                buildTitle(form) +
                ".",
            ),
          )
          .child(
            link(
              "decision-details",
              e.rules ? "Hide rules" : "View rules",
              (cx) => {
                e.rules = !e.rules;
                cx.notify();
              },
              null,
              false,
            ).h(20),
          ),
      );
    if (e.rules) {
      if (form.gateOutput) owner.child(note(form.gateOutput));
      for (const edge of form.routes ?? [])
        owner.child(note(edge.when + " → " + edge.stage));
      owner.child(
        note(
          "Acceptance requires successful checks and no blocking findings. Accepted changes stay on a local branch.",
        ),
      );
    }
    body.child(owner);
    body.child(
      group("SHADOW SCORING  ·  ADVISORY").child(
        pair()
          .child(
            field(
              "Threshold · 0–10 or blank to disable",
              inputs.threshold,
              false,
              34,
            ).flex_auto(),
          )
          .child(field("Sample · %", inputs.sampling, false, 34).flex_auto()),
      ),
    );
    if (form.scorer) {
      body.child(
        group("TASK SCORER")
          .child(
            row()
              .justify_between()
              .child(
                modelField(
                  v,
                  "",
                  inputs.scorerModel,
                  { model: inputs.scorerModel.value().trim() },
                  { scorer: true, compact: true },
                ),
              )
              .child(fileLink("rubric", "Open scoring rubric", form.scorer)),
          )
          .child(
            pair()
              .child(field("Rubric", inputs.rubric, true, 74).flex_auto())
              .child(field("Passing score", inputs.passing, false, 34).w(140)),
          )
          .child(
            note(
              (form.scorerName ?? "Task scorer") +
                " · Sample " +
                (form.scorerRate ?? 100) +
                "%",
            ),
          ),
      );
    }
    return;
  }
  if (index === form.stages.length) {
    body.child(
      section("OWNER DECISION")
        .child(input("Decision prompt", "gate"))
        .child(note("Patch acceptance always requires the owner.")),
    );
    if (form.gateOutput) body.child(note(form.gateOutput));
    for (const edge of form.routes ?? [])
      body.child(note(edge.when + " → " + edge.stage));
    body.child(
      note(
        "Acceptance requires successful checks and no blocking findings. Accepted changes stay on a local branch.",
      ),
    );
    const scoring = section("SHADOW SCORING · ADVISORY")
      .child(input("Threshold · 0–10 or blank to disable", "threshold"))
      .child(input("Sample · 0–100%", "sampling"));
    body.child(scoring);
    if (form.scorer)
      body.child(
        section("TASK SCORER")
          .child(
            modelField(
              v,
              "Scorer model",
              inputs.scorerModel,
              { model: inputs.scorerModel.value().trim() },
              { scorer: true },
            ),
          )
          .child(input("Passing score", "passing"))
          .child(input("Rubric", "rubric")),
      );
    if (form.scorer)
      body.child(
        row()
          .child(fileLink("rubric", "Open scoring rubric", form.scorer))
          .child(
            note(
              (form.scorerName ?? "Task scorer") +
                " · Sample " +
                (form.scorerRate ?? 100) +
                "%",
            ),
          ),
      );
    return;
  }
  const stage = form.stages[index];
  const prefix = workerPrefix(form, stage);
  if (!e.pane) return stagePane(v, body, control, fileLink, modelSettings);
  const tab = (id, title) =>
    button(
      "worker-" + id,
      title,
      (cx) => showPane(v, cx, id),
      id === e.pane ? "selected" : "link",
      v.state.pending,
    );
  body
    .child(
      row()
        .justify_between()
        .child(
          text(
            displayName(stage.worker),
            theme().foreground,
            21,
          ).font_semibold(),
        )
        .child(
          open(
            "back-stage",
            "← Back to " + stageTitle(form.stages, index),
            null,
          ),
        ),
    )
    .child(
      label(
        "Used by " +
          workerUsage(form, stage.worker).replace(/, ([^,]+)$/, " and $1"),
      ),
    )
    .child(
      row()
        .child(tab("worker", "Settings"))
        .child(
          tab(
            "skills",
            "Skills  ·  " +
              new Set(
                e.skills
                  .filter(
                    (s) =>
                      !s.remove && (!s.worker || s.worker === stage.worker),
                  )
                  .map((s) => s.name.value()),
              ).size,
          ),
        ),
    );
  if (e.pane === "skills") {
    body.child(rule()).child(skillList(v, stage.worker));
    return;
  }
  body
    .child(rule())
    .child(modelSettings(v, prefix))
    .child(
      field("Worker instructions", inputs[prefix + "instructions"], true, 80),
    )
    .child(
      note(
        "To change only " +
          stageTitle(form.stages, index) +
          ", edit its stage prompt.",
      ),
    )
    .child(
      row().child(fileLink("worker", "Open worker instructions", stage.file)),
    );
}
function workerPrefix(form, stage) {
  return form.stages.findIndex((item) => item.worker === stage.worker) + ".";
}
