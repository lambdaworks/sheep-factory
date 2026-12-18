import { modelField, modelSummary } from "./model-picker.js";
import { effectiveSettings } from "./model-checks.js";
import { InputState, TextareaState } from "gpui-base";
import { theme } from "herdr";
import { button, field, note, row, section, stack, text } from "./shared.js";
import { workflowSections } from "../model.js";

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
  return modelField(
    v,
    "Model and thinking",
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
  const { index, form } = editor;
  const nav = v.narrow ? row().gap(4) : stack().w(185).gap(3);
  for (const [i, title, detail] of workflowSections(form)) {
    if (!v.narrow && (i === 0 || i === 3))
      nav.child(
        note(i === 0 ? "Workers" : "Decision")
          .font_semibold()
          .mt(8)
          .px(9),
      );
    const caption = v.narrow
      ? text(i < 3 ? title + " · " + detail : title, theme().foreground, 12)
          .max_w(180)
          .truncate()
      : stack()
          .gap(1)
          .child(text(title, theme().foreground, 13).font_medium())
          .child(note(detail).max_w(166).truncate());
    nav.child(
      button(
        "visual-tab-" + i,
        caption,
        (cx) => {
          editor.index = i;
          v.state.stageIndex = i;
          v.state.modelPicker = null;
          cx.notify();
        },
        index === i ? "selected" : "link",
        v.state.pending,
      )
        .h(v.narrow ? 29 : 49)
        .px(9)
        .justify_start()
        .accessibility_label(title + " · " + detail),
    );
  }
  const pane = stack().flex_1().gap(13);
  workflowPane(v, pane);
  body.child((v.narrow ? stack() : row().items_start()).child(nav).child(pane));
}

function workflowPane(v, body) {
  const { index, form, inputs } = v.factoryEdit.visual;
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
  const links = row().child(
    fileLink("worker", "Open worker instructions", stage.file),
  );
  if (!stage.promptFile || /\.(md|markdown)$/i.test(stage.promptFile))
    links.child(
      fileLink(
        "prompt",
        stage.promptFile ? "Open prompt file" : "Open factory.yaml",
        stage.promptFile ?? "factory.yaml",
      ),
    );
  body.child(details.child(links));
  if (index > 0) {
    checks();
    body.child(
      note(
        "Checks run on the patch. New regression tests also run on the original code for comparison.",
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
