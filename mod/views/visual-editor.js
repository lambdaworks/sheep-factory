import { modelField, modelSummary } from "./model-picker.js";
import { effectiveSettings, efforts } from "./model-checks.js";
import { InputState, TextareaState } from "gpui-base";
import { theme } from "herdr";
import { button, field, note, row, section, text } from "./shared.js";

const tabs = ["Scope", "Build", "Review", "Owner", "Defaults"];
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
  return {
    form,
    index,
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
  const list = section(shared ? "SHARED SKILLS" : "SKILLS");
  const visible = editor.skills.filter(
    (skill) => skill.worker === worker || (!shared && !skill.worker),
  );
  const duplicate = (skill, who) =>
    editor.skills.find(
      (other) =>
        other !== skill &&
        other.worker === who &&
        !other.remove &&
        other.name.value() === skill.name.value(),
    );
  for (const [i, skill] of visible.entries()) {
    const local = !!skill.worker;
    const override = local && duplicate(skill, "");
    const hidden = !shared && !local && duplicate(skill, worker);
    const label = skill.remove
      ? "Will remove"
      : hidden
        ? "Overridden here"
        : override
          ? "Worker override"
          : local
            ? "Worker only"
            : "Shared";
    const actions = row().child(note(label));
    const disabled = v.state.pending;
    const line = row()
      .justify_between()
      .child(text(skill.name.value() || "New skill").font_semibold());
    const btn = (id, title, click, style = "") =>
      button("visual-skill-" + i + id, title, click, style, disabled);
    if (!skill.remove) {
      actions.child(
        btn("toggle", skill.expanded ? "Done" : "Edit", (cx) => {
          skill.expanded = !skill.expanded;
          cx.notify();
        }),
      );
      if (!shared && !local && !hidden && skill.name.value())
        actions.child(
          btn("override", "Override", (cx) =>
            addSkill(v, cx, worker, skill.name.value(), skill.body.value()),
          ),
        );
    }
    if (skill.expanded || skill.remove)
      actions.child(
        btn(
          "remove",
          skill.remove
            ? "Undo"
            : skill.fresh
              ? "Cancel"
              : override
                ? "Use shared"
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
    if (!skill.expanded || skill.remove) continue;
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
    if (!local)
      list.child(
        note("Shared edits affect every worker without its own override."),
      );
    if (skill.fresh) list.child(field("Skill name", skill.name));
    list.child(field("Instructions", skill.body, true));
  }
  if (!visible.length)
    list.child(
      note(
        shared ? "Shared skills apply across stages." : "No skills assigned.",
      ),
    );
  list.child(
    row().child(
      button(
        "visual-add-skill",
        shared ? "+ Add shared skill" : "+ Add worker skill",
        (cx) => addSkill(v, cx, worker),
        "",
        v.state.pending,
      ),
    ),
  );
  return list;
}

function modelSettings(v, prefix) {
  const { inputs } = v.factoryEdit.visual;
  const model = inputs[prefix + "model"],
    reasoning = inputs[prefix + "reasoning"];
  const fallback = inputs[prefix + "fallback"];
  const useCodex =
    prefix && !model.value().trim() && fallback?.value() === "codex";
  const useDefault = prefix && !model.value().trim() && !useCodex;
  const defaultModel = inputs.model.value() || "Codex default";
  const label = useCodex
    ? "Model · Codex default"
    : useDefault
      ? "Model · Inherits " + defaultModel
      : prefix
        ? "Model · Worker override"
        : "Default model";
  const settings = effectiveSettings(inputs, prefix);
  const pane = modelField(v, label, model, settings);
  const available = v.state.catalog?.models.find(
    (item) => item.id === settings.model,
  )?.levels;
  const levels = row();
  const options = ["off", ...efforts];
  if (prefix) options.unshift("inherit");
  for (const key of options) {
    const title =
      key === "inherit"
        ? "Inherit · " + inputs.reasoning.value()
        : key === "off"
          ? "Unset"
          : key === "xhigh"
            ? "Extra high"
            : key[0].toUpperCase() + key.slice(1);
    levels.child(
      button(
        "reasoning-" + key,
        title,
        (cx) => {
          reasoning.set_value(key);
          changed(v, cx);
        },
        key === reasoning.value() ? "selected" : "link",
        v.state.pending ||
          (available && efforts.includes(key) && !available.includes(key)),
      ),
    );
  }
  pane.child(note("Reasoning")).child(levels);
  if (prefix && !useDefault)
    pane.child(
      row().child(
        button(
          "inherit-model",
          "Use factory model",
          (cx) => {
            fallback?.set_value("inherit");
            model.set_value("");
            changed(v, cx);
          },
          "link",
          v.state.pending,
        ),
      ),
    );
  return pane;
}

export function visualEditor(v, body) {
  const editor = v.factoryEdit.visual;
  const { index, form, inputs } = editor;
  const nav = row();
  for (const i of [4, 0, 1, 2, 3]) {
    const title = tabs[i];
    if (i !== 4 && !v.narrow) nav.child(note("→"));
    nav.child(
      button(
        "visual-tab-" + i,
        title,
        (cx) => {
          editor.index = i;
          v.state.stageIndex = i;
          v.state.modelPicker = null;
          cx.notify();
        },
        index === i ? "selected" : "link",
        v.state.pending,
      ),
    );
  }
  body.child(nav);
  const input = (title, key) => field(title, inputs[key], multi(key));
  const fileLink = (id, title, file) =>
    button(
      "visual-source-" + id,
      title,
      (cx) => v.editFactory(cx, file),
      "link",
      v.state.pending,
    );
  const checks = () => {
    for (const check of form.checks ?? [])
      body.child(note("Independent check · " + check.argv.join(" ")));
  };
  if (index === 4) {
    body.child(
      section("FACTORY DEFAULTS")
        .child(input("Factory name", "name"))
        .child(modelSettings(v, ""))
        .child(input("Maximum attempts", "attempts"))
        .child(note("The independent node-test check is required.")),
    );
    checks();
    modelSummary(v, body, {
      stages: form.stages.map((stage, i) => effectiveSettings(inputs, i + ".")),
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
  if (index === 3) {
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
        "Acceptance requires a reproduced failure, a passing suite and no blocking findings. Accepted changes stay on a local branch.",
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
              true,
            ),
          )
          .child(input("Passing score", "passing"))
          .child(input("Rubric", "rubric")),
      );
    if (form.scorer)
      body.child(
        row()
          .child(fileLink("rubric", "Scorer file", form.scorer))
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
  const prefix = index + ".";
  const card = section("WORKER   /   " + stage.worker)
    .child(modelSettings(v, prefix))
    .child(input("Worker instructions", prefix + "instructions"));
  if (!stage.promptFile || /\.(md|markdown)$/i.test(stage.promptFile))
    card.child(
      input(
        "Stage prompt · " + (stage.promptFile || "Inline"),
        prefix + "prompt",
      ),
    );
  else
    card.child(
      text(
        "Edit " + stage.promptFile + " in the source directory.",
        theme().muted,
      ),
    );
  body.child(card).child(skillList(v, stage.worker));
  const details = section("STAGE DETAILS").child(
    note([stage.name, stage.role, stage.mode].filter(Boolean).join(" · ")),
  );
  if (stage.inputs) details.child(note("Input · " + stage.inputs));
  if (stage.outputs) details.child(note("Output · " + stage.outputs));
  const links = row().child(fileLink("worker", "Worker file", stage.file));
  if (!stage.promptFile || /\.(md|markdown)$/i.test(stage.promptFile))
    links.child(
      fileLink("prompt", "Prompt source", stage.promptFile ?? "factory.yaml"),
    );
  body.child(details.child(links));
  if (index > 0) {
    checks();
    body.child(
      note(
        "The regression test must fail on the original code and the suite must pass on the patch.",
      ),
    );
  }
  if (index === 2)
    body.child(
      note(
        "Blocking findings prevent acceptance. The owner makes the final decision.",
      ),
    );
}
