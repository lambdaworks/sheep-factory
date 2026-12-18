import { title, link, rule, split, label, icon } from "./workflow-ui.js";
import { modelField, modelSummary } from "./model-picker.js";
import { effectiveSettings } from "./model-checks.js";
import { InputState, TextareaState } from "gpui-base";
import { theme } from "herdr";
import { button, field, note, row, section, stack, text } from "./shared.js";
import { stageTitle } from "../model.js";
import {
  diagram,
  previewPane,
  stagePane,
  workerUsage,
  showPane,
} from "./workflow.js";

const multi = (key) => /instructions$|prompt$|^gate$|^rubric$/.test(key);

function changed(v, cx) {
  const d = v.factoryEdit;
  if (!d) return;
  d.status = "";
  d.diagnostic = null;
  d.confirm = false;
  v.state.notice = "";
  cx.notify();
}

function control(v, value, large = false, placeholder = "") {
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

function modelSettings(v, prefix) {
  const { inputs } = v.factoryEdit.visual;
  return modelField(
    v,
    "Model & thinking",
    inputs[prefix + "model"],
    effectiveSettings(inputs, prefix),
    {
      reasoning: inputs[prefix + "reasoning"],
      fallback: inputs[prefix + "fallback"],
      defaults: prefix ? effectiveSettings(inputs, "") : null,
    },
  );
}

export function visualEditor(v, body) {
  const editor = v.factoryEdit.visual;
  const nav = diagram(v, control);
  const pane = stack().flex_1().gap(13);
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
      .min_h(405)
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
  body.child(split(v, nav, pane));
}
const displayName = (name) => name[0].toUpperCase() + name.slice(1);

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
      body.child(note("Independent check · " + check.argv.join(" ")));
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
            text("DECISION  →  BUILD", theme().accent, 11).font_family("Menlo"),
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
      .child(
        row()
          .justify_between()
          .child(label("Maximum attempts"))
          .child(field("", inputs.attempts, false, 36).w(66)),
      )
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
        .child(modelSettings(v, ""))
        .child(input("Maximum attempts", "attempts"))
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
  if (!e.pane) return stagePane(v, body, control, fileLink);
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
