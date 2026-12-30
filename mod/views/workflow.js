import { gateSettings, gateChange } from "./gates.js";
import { branchMap, returnPath, routeChange, stageRoutes } from "./routes.js";
import { chooseSkill } from "./factory-navigation.js";
import { selector } from "./selector.js";
import { Popover, Button } from "gpui-base";
import { title, icon, label, rule, link, stackFields } from "./workflow-ui.js";
import { theme } from "herdr";
import {
  buildStage,
  buildTitle,
  stageTitle,
  workflowSections,
} from "../model.js";
import { button, field, note, row, stack, text, trackField } from "./shared.js";
import { modelField } from "./model-picker.js";
import { effectiveSettings } from "./model-checks.js";

export function showPane(v, cx, pane, index = v.factoryEdit.visual.index) {
  const e = v.factoryEdit.visual;
  e.index = index;
  if (!pane && index === e.form.stages.length && v.state.data.activeRevision) {
    v.state.importSettings = false;
    v.state.runnerSettings = false;
    v.state.scoring = true;
    pane = "scoring";
  }
  if (index < e.form.stages.length) v.state.stageIndex = index;
  if (
    (pane === "worker" || pane === "skills") &&
    !e.preview &&
    e.pane !== "delete"
  ) {
    v.state.worker = e.form.stages[index]?.worker ?? v.state.worker;
    if (pane === "skills") {
      e.selectedSkill =
        e.skills.find((a) => !a.remove && a.worker === v.state.worker) ??
        e.skills.find((a) => !a.remove && !a.worker);
    }
  }
  if (pane === "delete") {
    e.replacement = null;
    e.confirmDelete = false;
  }
  v.state.menu = null;
  v.state.factorySection = null;
  e.pane = pane;
  e.preview = null;
  e.menu = false;
  e.hover = null;
  v.state.modelPicker = null;
  v.state.notice = "";
  cx.notify();
}

const display = (name) => (name ? name[0].toUpperCase() + name.slice(1) : "");
const slug = (value) => value.trim().toLowerCase().replace(/\s+/g, "-");

export function workflowPreview(e) {
  const { preview: p } = e;
  if (!p) return;
  if (p.kind === "gates") return gateChange(p);
  if (p.kind === "routes") return routeChange(p);
  const name = slug(p.name.value());
  const { kind, stage } = p;
  if (kind === "insert")
    return {
      kind,
      stage,
      name,
      worker: p.worker,
      prompt: p.body.value().trim(),
    };
  return {
    kind,
    stage,
    name,
    ...(kind === "newWorker" ? { role: p.role } : {}),
    instructions: p.body.value().trim(),
    model: p.model.value(),
    reasoning: p.reasoning.value(),
    fallback: p.fallback.value(),
  };
}

function nameIssue(form, op) {
  const stage = op.kind === "insert";
  if (!op.name)
    return stage ? "Stage name is required." : "Worker name is required.";
  if (!/^[a-z][a-z0-9_-]{0,63}$/.test(op.name))
    return "Start the name with a letter. Use up to 64 letters, digits, dashes or underscores.";
  if (
    (stage ? form.stages : form.workers).some(
      (item) => item.name.toLowerCase() === op.name,
    ) ||
    (stage &&
      [
        "start",
        "end",
        "foreman",
        "scope",
        "build",
        "review",
        "decision",
      ].includes(op.name))
  )
    return "Choose a different name. This one is in use or reserved.";
}

export function startPreview(v, cx, control, kind, index) {
  showPane(v, cx, null, index);
  const e = v.factoryEdit.visual;
  e.preview = {
    kind,
    stage: e.form.stages[index].name,
    name: trackField(
      control(v, "", false, kind === "insert" ? "Verify" : "Verifier"),
    ),
    body: trackField(
      control(
        v,
        "",
        true,
        kind === "insert"
          ? "Describe what this stage should do."
          : "What should this worker do?",
      ),
    ),
    role: "implement",
    worker: e.form.stages[0].worker,
    model: control(v, ""),
    reasoning: control(v, "inherit"),
    fallback: control(v, "inherit"),
  };
}

function workerPicker(v, control, inline = false) {
  const e = v.factoryEdit.visual;
  const { form, index, preview } = e;
  const stage = form.stages[index];
  const current = preview?.worker ?? stage.worker;
  const caption = row()
    .flex_1()
    .flex_nowrap()
    .gap(4)
    .justify_between()
    .child(text(display(current)).flex_1().truncate().font_medium());
  const locked = v.state.pending;
  const picker = stack().gap(4);
  if (!preview && index === 0)
    return picker.child(
      row()
        .justify_between()
        .child(text(display(current)).font_medium())
        .child(inline ? icon("lock") : note("Required foreman"))
        .h(40)
        .px(10)
        .bg(theme().raised)
        .rounded(6),
    );
  const trigger = Button.new("worker-picker")
    .h(40)
    .px(8)
    .rounded(7)
    .bg(theme().raised)
    .w_full()
    .disabled(locked)
    .cursor_pointer()
    .accessibility_label("Choose worker · " + current)
    .child(caption.child(icon(e.menu ? "up" : "down", theme().muted, 14)));
  if (e.menu) trigger.border_1().border_color(theme().accent);
  const menu = Popover.new("worker-menu")
    .anchor(
      preview && !stackFields(v)
        ? "top_right"
        : v.compactWorkflow
          ? "bottom_left"
          : "top_left",
    )
    .open(!!e.menu)
    .on_open_change((open, cx) => {
      if (!locked) {
        e.menu = open;
        cx.notify();
      }
    })
    .trigger(trigger);
  if (!e.menu) return picker.child(menu);
  const options = stack()
    .w(v.narrow ? 288 : inline ? 294 : 370)
    .max_h(290)
    .id("worker-options")
    .overflow_y_scrollbar()
    .bg(theme().raised)
    .rounded(9)
    .p(5)
    .gap(3)
    .border_1()
    .border_color(theme().input)
    .shadow_lg();
  const assigned = preview ? "analysis" : stage.kind;
  for (const { name, role } of [...form.workers].sort(
    (a, b) => Number(b.name === current) - Number(a.name === current),
  )) {
    if (
      assigned === "build" &&
      role !== "implement" &&
      !(role === "custom" && name === "builder")
    )
      continue;
    if (
      assigned === "review" &&
      role !== "review" &&
      !(role === "custom" && name === "reviewer")
    )
      continue;
    const selected = current === name;
    const used = workerUsage(form, name);
    options.child(
      button(
        "assign-" + name,
        row()
          .flex_1()
          .justify_between()
          .child(
            text((selected ? "✓  " : "") + display(name))
              .max_w(150)
              .truncate(),
          )
          .child(
            note(used || "Unassigned")
              .max_w(158)
              .truncate(),
          ),
        (cx) => {
          e.menu = false;
          if (preview) preview.worker = name;
          else if (!selected)
            return v.factoryAction(cx, "workflow", {
              kind: "assign",
              stage: stage.name,
              worker: name,
            });
          cx.notify();
        },
        selected ? "selected" : "link",
        locked,
      )
        .w_full()
        .accessibility_label(display(name) + " · " + used),
    );
  }
  if (!preview)
    options.child(
      button(
        "new-worker",
        "+ Create worker…",
        (cx) => startPreview(v, cx, control, "create", index),
        "link",
        locked,
      )
        .text_color(theme().accent)
        .justify_start(),
    );
  menu.content(options);
  return picker.child(menu);
}

export function workerUsage(form, worker) {
  return form.stages
    .flatMap((stage, i) =>
      stage.worker === worker ? [stageTitle(form.stages, i)] : [],
    )
    .join(", ");
}

export function diagram(v, control, read = null) {
  const t = theme(),
    e = read ?? v.factoryEdit.visual;
  const { form, index, preview: p } = e;
  const compact = v.compactWorkflow || v.narrow;
  const count = form.stages.length;
  const locked = v.state.pending || !!p || !!read?.summary;
  const configured = !!v.state.data.activeRevision;
  const width = 172;
  const step = compact ? 34 : 44;
  const gap = compact ? 32 : 52;
  const nav = (compact ? stack() : stack().w(width).relative()).gap(
    compact ? 4 : 0,
  );
  let stageRow;
  const choose = (cx, i, pane = null) => {
    if (read) {
      v.state.stageIndex = i;
      cx.notify();
    } else showPane(v, cx, pane, i);
  };
  const stageButton = (i, name, detail, kind, preview = false) => {
    const selected =
      preview ||
      (!read?.summary &&
        e.pane !== "rework" &&
        (!p || p.kind === "override") &&
        i === index);
    const owner = kind === "decision";
    const color = selected ? t.accent : t.foreground;
    const content = row()
      .flex_1()
      .gap(7)
      .child(
        icon(
          owner ? "worker" : kind,
          selected ? t.accent : owner ? t.ansi3 : t.muted,
          16,
        ),
      )
      .child(text(name, color, 15).flex_1().truncate().font_medium())
      .child(label(detail).max_w(83).truncate());
    const control = button(
      "visual-tab-" + i,
      content,
      (cx) => choose(cx, i),
      "link",
      locked,
    )
      .px(11)
      .h(step)
      .rounded(8)
      .border_1()
      .border_color(selected ? t.accent : t.input)
      .bg(
        selected
          ? t.accent.slice(0, 7) + "18"
          : owner
            ? t.ansi3.slice(0, 7) + "24"
            : t.surface,
      )
      .opacity(1)
      .accessibility_label(name + " · " + detail);
    if (preview) control.border_dashed();
    return control;
  };
  const build = buildStage(form);
  const kindAt = (i) =>
    form.stages[i]?.kind ??
    (i === count
      ? "decision"
      : i === count - 1
        ? "review"
        : i === build
          ? "build"
          : i === 0
            ? "scope"
            : "analysis");
  function reworkPath() {
    const selected = e.pane === "rework";
    const color = selected ? t.accent : t.muted;
    const rework = read
      ? text("Rework", t.accent, 12)
          .h(24)
          .flex()
          .items_center()
          .justify_center()
      : button(
          "workflow-rework",
          "Rework",
          (cx) => choose(cx, count, "rework"),
          selected ? "selected" : "link",
          locked,
        )
          .h(24)
          .px(0)
          .border_1()
          .border_color(selected ? t.accent : t.surface)
          .opacity(1)
          .text_color(t.accent)
          .text_size(12);
    return returnPath(color)
      .tooltip("Rework → " + buildTitle(form))
      .child(
        stack()
          .absolute()
          .top(0)
          .bottom(0)
          .right(-28)
          .justify_center()
          .child(rework.bg(selected ? t.raised : t.surface).w(56)),
      );
  }
  if (form.branched)
    return branchMap(v, form, {
      step,
      reworkPath,
      tile(i) {
        const stage = form.stages[i];
        return stageButton(
          i,
          stage ? stageTitle(form.stages, i) : "Decision",
          stage ? display(stage.worker) : "You",
          kindAt(i),
        ).w_full();
      },
    });
  const tile = (...args) => {
    const control = stageButton(...args);
    if (compact) {
      stageRow = row().gap(5).flex_nowrap().child(control.w(200));
    } else nav.child(control.w_full());
  };
  let y = 0,
    top = 0;
  const connector = (afterBuild, add, i, name) => {
    const hover = add && e.hover === i;
    const el = compact
      ? row().justify_center().gap(4).h(gap)
      : stack()
          .relative()
          .h(gap)
          .w(width)
          .child(
            stack()
              .absolute()
              .top(0)
              .left(width / 2)
              .h(gap - 1)
              .w(1)
              .bg(t.muted),
          )
          .child(
            row()
              .absolute()
              .top(gap - 10)
              .left(width / 2 - 6.5)
              .child(icon("down", t.muted, 14)),
          );
    if (add) {
      const btn = button(
        "add-stage-" + i,
        hover
          ? "+ Add stage"
          : text("+", t.accent, 14)
              .w(21)
              .h(21)
              .rounded(11)
              .bg(t.raised)
              .flex()
              .items_center()
              .justify_center(),
        (cx) => startPreview(v, cx, control, "insert", i),
        "link",
        locked,
      )
        .h(hover ? 24 : 21)
        .w(hover ? 97 : 21)
        .px(0)
        .rounded(12)
        .text_color(t.accent)
        .bg(t.raised)
        .on_hover((over, cx) => {
          if (over || e.hover === i) {
            e.hover = over ? i : null;
            cx.notify();
          }
        })
        .accessibility_label("Add stage after " + name);
      if (hover) btn.border_1().border_color(t.accent);
      if (!compact)
        btn
          .absolute()
          .left(width / 2 - (hover ? 48 : 10))
          .top(hover ? 13 : 14);
      el.child(btn);
    } else if (compact) el.child(text("↓", t.muted, 17));
    if (afterBuild && !hover) {
      const check = text("›_ node --test", t.muted, 11).font_family("Menlo");
      if (!compact)
        check
          .absolute()
          .top(17)
          .left(width / 2 + (add ? 19 : 12))
          .w(104);
      el.child(check);
    }
    nav.child(compact ? stageRow.child(el) : el);
    y += gap;
  };
  for (const [i, name, worker] of workflowSections(form).slice(1)) {
    const decision = i === count;
    const kind = kindAt(i);
    const creating = p?.kind === "create" && i === index;
    if (kind === "build") top = y + step / 2;
    tile(
      i,
      decision ? "Decision" : name,
      decision
        ? "You"
        : creating
          ? p.name.value() || "New worker"
          : display(worker),
      kind,
      creating,
    );
    if (decision) break;
    y += step;
    const add =
      i < count - 1 && p?.kind !== "insert" && !read && e.pane !== "rework";
    connector(kind === "build", add, i, name);
    if (i === index && p?.kind === "insert") {
      tile(
        -1,
        p.name.value().trim() || "New stage",
        display(p.worker),
        "analysis",
        true,
      );
      y += step;
      connector(false, false);
    }
  }
  if (!compact) {
    nav.child(
      reworkPath()
        .top(top)
        .h(y + step / 2 - top),
    );
  } else
    nav.child(
      stageRow.child(
        read
          ? label("↳ Rework to " + buildTitle(form))
          : link(
              "workflow-rework",
              "↳ Rework to " + buildTitle(form),
              (cx) => choose(cx, count, "rework"),
              null,
              locked,
            ),
      ),
    );
  const finish = row()
    .justify_center()
    .child(icon("stop"))
    .child(label("Accept or discard"));
  if (compact)
    return nav.child(
      stack()
        .items_center()
        .child(text("↓", t.muted, 17))
        .child(finish),
    );
  connector(false, false);
  nav.child(finish.h(20));
  return stack()
    .w(256)
    .min_h(configured ? 526 : 405)
    .border_r_1()
    .border_color(t.border)
    .child(
      configured ? stack().gap(19).child(title("Stages", 17)).child(nav) : nav,
    );
}
export function previewPane(v, body, control) {
  const e = v.factoryEdit.visual,
    p = e.preview;
  const op = workflowPreview(e);
  const standalone = p.kind === "newWorker";
  const insert = p.kind === "insert",
    action = insert
      ? "Add stage"
      : standalone
        ? "Create worker"
        : "Create and assign";
  const name = stageTitle(e.form.stages, e.index);
  const nameError = nameIssue(e.form, op);
  const bodyError = (insert ? op.prompt : op.instructions)
    ? null
    : insert
      ? "Stage prompt is required."
      : "Worker instructions are required.";
  const nameField = field(
    insert ? "Stage name" : "Worker name",
    p.name,
    false,
    40,
    { error: nameError },
  );
  const cancel = (cx) =>
    showPane(v, cx, p.replacing ? "delete" : standalone ? "worker" : null);
  if (standalone) body.min_h(405);
  body.child(
    row()
      .justify_between()
      .child(title(insert ? "Add stage" : "Create worker"))
      .child(
        button("close-preview", "×", cancel, "link", v.state.pending).text_size(
          17,
        ),
      ),
  );
  if (insert) {
    body
      .child(
        label(
          name +
            "    →    " +
            (p.name.value() || "New stage") +
            "    →    " +
            stageTitle(e.form.stages, e.index + 1),
        ),
      )
      .child(
        (stackFields(v) ? stack() : row().gap(14).items_start())
          .child(nameField.flex_1())
          .child(
            stack()
              .gap(7)
              .child(label("Worker"))
              .child(workerPicker(v, control))
              .flex_1(),
          ),
      );
  } else {
    body.child(nameField);
    if (standalone && !p.replacing) {
      body.child(label("Worker role")).child(
        selector(
          v,
          "new-role",
          p.role,
          "worker",
          ["implement", "review", "custom"].map((role) => ({
            id: "role-" + role,
            label: role,
            selected: role === p.role,
            pick(cx) {
              p.role = role;
              cx.notify();
            },
          })),
        ),
      );
    }
    const defaults = effectiveSettings(e.inputs, "");
    body.child(
      modelField(
        v,
        "Model & thinking",
        p.model,
        effectiveSettings(
          {
            model: e.inputs.model,
            reasoning: e.inputs.reasoning,
            "new.model": p.model,
            "new.reasoning": p.reasoning,
            "new.fallback": p.fallback,
          },
          "new.",
        ),
        { defaults, fallback: p.fallback, reasoning: p.reasoning },
      ),
    );
  }
  body.child(
    field(insert ? "Stage prompt" : "Worker instructions", p.body, true, 84, {
      error: bodyError,
      helper: insert
        ? "This stage is read-only. Its report is passed to the next stage."
        : "Starts with the factory’s shared skills.",
    }),
  );
  body
    .child(stack().flex_1())
    .child(rule())
    .child(
      row()
        .justify_end()
        .child(
          button("cancel-preview", "Cancel", cancel, "link", v.state.pending),
        )
        .child(
          button(
            "apply-preview",
            action,
            (cx) => v.factoryAction(cx, "workflow", op),
            "primary",
            v.state.pending || !!nameError || !!bodyError,
          )
            .h(38)
            .px(18),
        ),
    );
}

function nextStage(v, control) {
  const {
    form: { stages },
    index,
  } = v.factoryEdit.visual;
  const current = stages[index],
    next = stages[index + 1];
  if (!next)
    return button(
      "next-stage",
      row()
        .flex_1()
        .child(icon("worker"))
        .child(text("Decision").flex_1())
        .child(icon("lock")),
      (cx) => showPane(v, cx, null, index + 1),
      "",
      v.state.pending,
    )
      .w_full()
      .accessibility_label("Inspect decision");
  const label = stageTitle(stages, index + 1);
  const items = [
    {
      id: "open-next",
      label,
      icon: next.kind,
      selected: true,
      detail: "Open",
      pick: (cx) => showPane(v, cx, null, index + 1),
    },
  ];
  for (const [i, stage] of stages.entries()) {
    if (stage.kind !== "analysis" || stage === current || stage === next)
      continue;
    items.push({
      id: "move-next-" + stage.name,
      label: "Move " + stageTitle(stages, i) + " here",
      icon: "analysis",
      meta: "After " + stageTitle(stages, index) + ", before " + label,
      pick: (cx) =>
        v.factoryAction(cx, "workflow", {
          kind: "moveAfter",
          stage: current.name,
          name: stage.name,
        }),
    });
  }
  items.push({
    id: "insert-next",
    label: "Add stage…",
    pinned: true,
    icon: "plus",
    pick: (cx) => startPreview(v, cx, control, "insert", index),
  });
  return selector(v, "next-stage", label, next.kind, items, {
    field: true,
    alignStart: true,
    right: true,
  });
}

export function stagePane(v, body, control, fileLink, modelSettings) {
  const e = v.factoryEdit.visual,
    { form, index, inputs } = e;
  const stage = form.stages[index],
    file = stage.promptFile,
    t = theme();
  const locked = v.state.pending,
    configured = !!v.state.data.activeRevision;
  const name = stageTitle(form.stages, index);
  const prefix = form.stages.findIndex((x) => x.worker === stage.worker) + ".";
  const edit = (id, caption, pane, symbol) =>
    link(id, caption, (cx) => showPane(v, cx, pane), symbol, locked);
  const head = row().justify_between().child(title(name));
  if (e.added === stage.name)
    head.child(
      link(
        "show-yaml-diff",
        "View source changes",
        (cx) => v.factoryAction(cx, "changes"),
        "visual",
        locked,
      ),
    );
  else if (!file || /\.(md|markdown)$/i.test(file))
    head.child(
      fileLink(
        "prompt",
        configured ? "Prompt source" : file ? "Open prompt" : "Open source",
        file ?? "factory.yaml",
      ),
    );
  const skills = new Map();
  for (const skill of e.skills) {
    if (skill.remove || (skill.worker && skill.worker !== stage.worker))
      continue;
    const key = skill.name.value();
    if (skill.worker || !skills.has(key)) skills.set(key, skill);
  }
  const skillRow = row()
    .justify_between()
    .child(
      row()
        .child(icon("skills"))
        .child(
          label(
            configured
              ? display(stage.worker) + " skills"
              : skills.size + " skill" + (skills.size === 1 ? "" : "s"),
          ),
        ),
    );
  body.child(head);
  const worker = stack()
    .gap(6)
    .child(label("Worker"))
    .child(workerPicker(v, control, true));
  if (configured) {
    skillRow.child(edit("edit-worker", "Edit worker", "worker", "edit"));
    const settings = effectiveSettings(inputs, prefix);
    const modelName = settings.model || "Codex default";
    const level =
      settings.reasoning === "off"
        ? "Default"
        : settings.reasoning === "xhigh"
          ? "Extra high"
          : display(settings.reasoning);
    const model = stack()
      .gap(6)
      .child(label(display(stage.worker) + " model"))
      .child(
        button(
          "stage-model",
          row()
            .gap(6)
            .flex_nowrap()
            .flex_1()
            .child(text(modelName).truncate().flex_1())
            .child(note("·  " + level))
            .child(text("↗", t.muted, 14)),
          (cx) => showPane(v, cx, "worker"),
          "",
          locked,
        )
          .h(40)
          .w_full()
          .bg(t.chrome)
          .border_1()
          .border_color(t.input)
          .tooltip(modelName + " · " + level + " · Edit worker")
          .accessibility_label(
            "Edit " + display(stage.worker) + " model and thinking",
          ),
      );
    const compact = v.narrow || (v.workspaceWidth ?? 632) < 610;
    const balanced = v.workspaceWidth >= 740;
    body.child(
      compact
        ? stack().child(worker).child(model)
        : row()
            .gap(balanced ? 18 : 12)
            .items_start()
            .flex_nowrap()
            .child(worker.flex_1())
            .child(
              balanced
                ? model.flex_1()
                : model.w((v.workspaceWidth ?? 632) >= 630 ? 203 : 178),
            ),
    );
  } else {
    skillRow.child(edit("edit-skills", "Edit skills", "skills", "edit"));
    const model = modelSettings(v, prefix, 208);
    body.child(
      v.compactWorkflow || v.narrow || (v.panelWidth ?? 820) < 780
        ? stack().child(worker).child(model)
        : row()
            .items_start()
            .gap(12)
            .flex_nowrap()
            .child(worker.flex_1())
            .child(model.w(208)),
    );
  }
  if (stage.offPath)
    body.child(
      note(
        "Off path · No route from Start reaches this stage. Its definition is preserved.",
      ),
    );
  if (form.branched || form.stages.length > 3)
    body.child(
      note(
        stage.mode === "inline"
          ? "Inline · Continues the enclosing " +
              display(stage.worker) +
              " session."
          : "Child · Uses a separate " + display(stage.worker) + " session.",
      ),
    );
  if (stage.parent)
    body.child(
      button(
        "open-parent",
        "← " + display(stage.parent),
        (cx) =>
          showPane(
            v,
            cx,
            null,
            form.stages.findIndex((s) => s.name === stage.parent),
          ),
        "link",
      ),
    );
  if (stage.start) {
    body.child(title("Inside " + name, 15));
    for (const [j, s] of form.stages.entries())
      if (s.parent === stage.name)
        body.child(
          button(
            "child-stage-" + j,
            stageTitle(form.stages, j) + "  ·  " + s.mode,
            (cx) => showPane(v, cx, null, j),
            "",
            locked,
          ).w_full(),
        );
  } else if (!file || /\.(md|markdown)$/i.test(file))
    body.child(
      field(
        "Stage prompt",
        inputs[index + ".prompt"],
        true,
        configured ? (v.panelHeight >= 800 ? 124 : 92) : 60,
        configured ? { padding: 8 } : undefined,
      ),
    );
  else body.child(label("Edit " + file + " in the source directory."));
  if (configured) {
    if (form.branched || stage.inputs)
      body.child(field("Inputs", inputs[index + ".inputs"], true, 58));
    body.child(
      field("Expected output", inputs[index + ".outputs"], true, 64, {
        padding: 8,
      }),
    );
    gateSettings(v, body, control, stage);
    const routes = stack().gap(6);
    stageRoutes(v, routes, control, showPane);
    if (!form.branched || stage.kind === "review")
      routes.child(nextStage(v, control));
    body.child(routes);
    const chips = row().gap(7);
    for (const [key, skill] of skills) {
      chips.child(
        button(
          "stage-skill-" + key,
          row()
            .gap(6)
            .flex_nowrap()
            .child(icon("skills", t.muted, 13))
            .child(
              text(key || "New skill", t.foreground, 12)
                .max_w(180)
                .truncate(),
            ),
          (cx) => chooseSkill(v, cx, skill),
          "",
          locked,
        )
          .h(27)
          .px(9)
          .accessibility_label(
            key + " · " + (skill.worker ? display(skill.worker) : "Shared"),
          ),
      );
    }
    if (!skills.size)
      chips.child(edit("edit-skills", "Manage skills", "skills", "skills"));
    body.child(stack().gap(7).child(skillRow).child(chips));
  } else {
    body
      .child(
        stack()
          .gap(5)
          .child(
            row()
              .justify_between()
              .child(label("Worker instructions"))
              .child(
                edit("edit-worker", "Edit worker", "worker", "edit").h(18),
              ),
          )
          .child(field(null, inputs[prefix + "instructions"], true, 60)),
      )
      .child(skillRow);
    if (form.stages.filter((item) => item.worker === stage.worker).length > 1)
      body.child(
        note("Worker edits apply to " + workerUsage(form, stage.worker) + "."),
      );
  }
  if (stage.kind === "analysis" && !form.branched)
    body.child(
      row().child(
        link(
          "remove-stage",
          "Remove stage",
          (cx) =>
            v.factoryAction(cx, "workflow", {
              kind: "remove",
              stage: stage.name,
            }),
          "trash",
          locked,
          t.ansi1,
        ),
      ),
    );
}
