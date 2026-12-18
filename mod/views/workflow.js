import { Popover, Button } from "gpui-base";
import { title, icon, label, rule, link } from "./workflow-ui.js";
import { theme } from "herdr";
import { stageTitle, workflowSections } from "../model.js";
import { button, field, note, row, stack, text } from "./shared.js";
import { modelField } from "./model-picker.js";
import { effectiveSettings } from "./model-checks.js";

export function showPane(v, cx, pane, index = v.factoryEdit.visual.index) {
  const e = v.factoryEdit.visual;
  e.index = v.state.stageIndex = index;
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
    instructions: p.body.value().trim(),
    model: p.model.value(),
    reasoning: p.reasoning.value(),
    fallback: p.fallback.value(),
  };
}

function issue(form, op) {
  const stage = op.kind === "insert";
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
  if (!(stage ? op.prompt : op.instructions))
    return stage
      ? "Write a prompt for this stage."
      : "Write instructions for this worker.";
}

export function startPreview(v, cx, control, kind, index) {
  showPane(v, cx, null, index);
  const e = v.factoryEdit.visual;
  e.preview = {
    kind,
    stage: e.form.stages[index].name,
    name: control(v, "", false, kind === "insert" ? "Verify" : "Verifier"),
    body: control(
      v,
      "",
      true,
      kind === "insert"
        ? "What should this stage report?"
        : "What should this worker do?",
    ),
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
  const settings = effectiveSettings(
    e.inputs,
    form.stages.findIndex((item) => item.worker === stage.worker) + ".",
  );
  const caption = row()
    .flex_1()
    .justify_between()
    .child(text(display(current)).max_w(165).truncate().font_medium());
  if (!inline && !preview && !v.narrow)
    caption.child(
      note(
        [
          settings.model || "Codex default",
          settings.reasoning === "off"
            ? "Default"
            : display(settings.reasoning),
        ].join(" · "),
      )
        .max_w(190)
        .truncate(),
    );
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
    .px(12)
    .rounded(6)
    .bg(theme().raised)
    .w_full()
    .disabled(locked)
    .cursor_pointer()
    .accessibility_label("Choose worker · " + current)
    .child(caption.child(note(e.menu ? "▴" : "▾")));
  const menu = Popover.new("worker-menu")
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
    .w(v.narrow ? 288 : 370)
    .max_h(290)
    .id("worker-options")
    .overflow_y_scrollbar()
    .bg(theme().chrome)
    .rounded(8)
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
  const full = !!v.state.data.activeRevision || !!read || e.pane === "rework";
  const width = full ? 200 : 212;
  const extra = count > 3 || p?.kind === "insert";
  const step = compact ? 34 : full && !extra ? 54 : extra ? 43 : 46;
  const nav = (compact ? row() : stack().w(width).relative()).gap(
    compact ? 4 : 0,
  );
  const choose = (cx, i, pane = null) => {
    if (read) {
      v.state.stageIndex = i;
      cx.notify();
    } else showPane(v, cx, pane, i);
  };
  const tile = (i, name, detail, kind, preview = false) => {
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
    nav.child(compact ? control.w(200) : control.w_full());
  };
  let y = 0,
    top = 0;
  const connector = (height, afterBuild, add, i, name) => {
    const el = row().justify_center().gap(4).h(height).relative();
    if (!compact && add)
      el.child(
        stack()
          .absolute()
          .top(0)
          .left(width / 2)
          .h(height)
          .w(1)
          .bg(t.muted),
      );
    if (add) {
      const hover = e.hover === i;
      const plus = text("+", t.accent, 12)
        .w(16)
        .h(16)
        .rounded(8)
        .bg(t.raised)
        .flex()
        .items_center()
        .justify_center();
      const btn = button(
        "add-stage-" + i,
        hover ? "+ Add stage" : plus,
        (cx) => startPreview(v, cx, control, "insert", i),
        "link",
        locked,
      )
        .h(hover ? 24 : 28)
        .w(hover ? 96 : 30)
        .px(0)
        .rounded(6)
        .text_color(t.accent)
        .bg(hover ? t.selected : t.surface)
        .on_hover((over, cx) => {
          if (over || e.hover === i) {
            e.hover = over ? i : null;
            cx.notify();
          }
        })
        .accessibility_label("Add stage after " + name);
      if (hover) btn.border_1().border_color(t.accent);
      if (height === 59)
        btn
          .absolute()
          .left(width / 2 - (hover ? 48 : 15))
          .top(hover ? 29 : 27);
      el.child(btn);
    } else el.child(text("↓", t.muted, 17));
    if (afterBuild && !(add && e.hover === i && height !== 59)) {
      const check = text("›_ node --test", t.muted, 11).font_family("Menlo");
      if (!compact)
        check
          .absolute()
          .top(height === 59 ? 1 : height / 2 - 9)
          .left(width / 2 + 15)
          .w(104);
      el.child(check);
    }
    nav.child(el);
    y += height;
  };
  for (const [i, name, worker] of workflowSections(form).slice(1)) {
    const decision = i === count;
    const kind = decision
      ? "decision"
      : (form.stages[i].kind ??
        (name === "Build" ? "build" : name === "Review" ? "review" : "scope"));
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
    const roomy = count === 3 && kind === "build" && !p;
    connector(
      compact
        ? 32
        : extra
          ? 32
          : full
            ? 34
            : roomy
              ? 59
              : i === count - 1
                ? 32
                : 42,
      kind === "build",
      add,
      i,
      name,
    );
    if (i === index && p?.kind === "insert") {
      tile(
        -1,
        p.name.value().trim() || "New stage",
        display(p.worker),
        "analysis",
        true,
      );
      y += step;
      connector(32, false, false);
    }
  }
  if (!compact) {
    const height = y + step / 2 - top;
    const selected = e.pane === "rework";
    const color = selected ? t.accent : t.muted;
    const turn = 277;
    nav
      .child(
        stack()
          .absolute()
          .left(width)
          .top(top)
          .w(turn - width)
          .h(height)
          .border_r_1()
          .border_t_1()
          .border_b_1()
          .border_color(color)
          .rounded_r(12),
      )
      .child(
        text("‹", color, 19)
          .absolute()
          .left(width)
          .top(top - 16),
      );
    const rework = read
      ? text("Rework", t.accent, 13)
          .w(72)
          .h(28)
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
          .h(28)
          .px(7)
          .border_1()
          .border_color(selected ? t.accent : t.surface)
          .opacity(1)
          .text_color(t.accent)
          .text_size(13);
    nav.child(
      rework
        .absolute()
        .bg(selected ? t.selected : t.surface)
        .w(76)
        .left(turn - 38)
        .top(top + height / 2 - 14),
    );
  } else
    nav.child(
      read
        ? label("↳ Rework to Build")
        : link(
            "workflow-rework",
            "↳ Rework to Build",
            (cx) => choose(cx, count, "rework"),
            null,
            locked,
          ),
    );
  nav.child(
    stack()
      .items_center()
      .gap(0)
      .child(text("↓", t.muted, 17))
      .child(row().child(icon("stop")).child(label("Accept or discard"))),
  );
  if (compact) return nav;
  return stack()
    .w(342)
    .min_h(full ? 376 : 405)
    .border_r_1()
    .border_color(t.border)
    .child(nav);
}
export function previewPane(v, body, control) {
  const e = v.factoryEdit.visual,
    p = e.preview;
  const op = workflowPreview(e);
  const insert = p.kind === "insert",
    action = insert ? "Add stage" : "Create and assign";
  const name = stageTitle(e.form.stages, e.index);
  const cancel = (cx) => showPane(v, cx, null);
  body.min_h(405).child(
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
        (v.compactWorkflow ? stack() : row().gap(14).items_start())
          .child(field("Stage name", p.name, false, 40).flex_1())
          .child(
            stack()
              .gap(5)
              .child(label("Worker"))
              .child(workerPicker(v, control))
              .flex_1(),
          ),
      );
  } else {
    body.child(field("Worker name", p.name, false, 40));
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
  body
    .child(
      field(insert ? "Stage prompt" : "Worker instructions", p.body, true, 64),
    )
    .child(
      note(
        insert
          ? "Read only · Passes a report to the next stage."
          : "Starts with the factory’s shared skills.",
      ),
    );
  const problem = issue(e.form, op);
  if (problem && (p.name.value() || p.body.value()))
    body.child(text(problem, theme().blocked, 12));
  body
    .child(stack().flex_1())
    .child(rule())
    .child(
      row()
        .justify_end()
        .child(
          button(
            "cancel-preview",
            "Cancel",
            (cx) => showPane(v, cx, null),
            "link",
            v.state.pending,
          ),
        )
        .child(
          button(
            "apply-preview",
            action,
            (cx) => v.factoryAction(cx, "workflow", op),
            "primary",
            v.state.pending || !!problem,
          )
            .h(38)
            .px(18),
        ),
    );
}

export function stagePane(v, body, control, fileLink) {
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
        "View YAML changes",
        (cx) => v.factoryAction(cx, "changes"),
        "visual",
        locked,
      ),
    );
  else if (!file || /\.(md|markdown)$/i.test(file))
    head.child(
      fileLink(
        "prompt",
        file ? "Open prompt" : "Open YAML",
        file ?? "factory.yaml",
      ),
    );
  const skills = new Set(
    e.skills
      .filter((s) => !s.remove && (!s.worker || s.worker === stage.worker))
      .map((s) => s.name.value()),
  );
  const skillRow = row()
    .justify_between()
    .child(
      row()
        .child(icon("skills"))
        .child(label(skills.size + " skill" + (skills.size === 1 ? "" : "s"))),
    );
  const skillLinks = row().gap(16);
  if (configured)
    skillLinks.child(edit("edit-worker", "Edit worker", "worker", "worker"));
  skillLinks.child(edit("edit-skills", "Edit skills", "skills", "edit"));
  skillRow.child(skillLinks);
  body.child(head);
  const worker = stack().gap(5);
  if (configured) {
    worker.child(label("Worker")).child(workerPicker(v, control, true));
    const compact =
      v.compactWorkflow || v.narrow || (v.panelWidth ?? 820) < 810;
    const model = modelField(
      v,
      "Model & thinking",
      inputs[prefix + "model"],
      effectiveSettings(inputs, prefix),
      {
        defaults: effectiveSettings(inputs, ""),
        fallback: inputs[prefix + "fallback"],
        reasoning: inputs[prefix + "reasoning"],
        inline: true,
        width: compact ? 222 : 208,
      },
    );
    body.child(
      (compact ? stack() : row().items_start().gap(12))
        .child(worker.flex_1())
        .child(compact ? model : model.w(208)),
    );
  } else {
    worker
      .child(
        row()
          .justify_between()
          .child(label("Worker"))
          .child(edit("edit-worker", "Edit worker", "worker", "edit")),
      )
      .child(workerPicker(v, control));
    body.child(worker).child(skillRow).child(rule());
  }
  if (!file || /\.(md|markdown)$/i.test(file))
    body.child(field("Stage prompt", inputs[index + ".prompt"], true, 60));
  else body.child(label("Edit " + file + " in the source directory."));
  if (configured) {
    body.child(
      field("Worker instructions", inputs[prefix + "instructions"], true, 60),
    );
    const usage = workerUsage(form, stage.worker);
    if (usage.includes(",")) body.child(label("Shared by " + usage));
    body.child(skillRow);
  } else {
    const next =
      index + 1 < form.stages.length
        ? stageTitle(form.stages, index + 1)
        : "Decision";
    const description =
      stage.kind === "build"
        ? next + " follows Build once the checks pass."
        : stage.kind === "analysis"
          ? next + " receives the read-only report with the patch."
          : stage.kind === "review"
            ? "You decide whether to accept the patch. Blocking findings prevent acceptance."
            : next + " receives the scope and verification plan.";
    body.child(
      stack().gap(3).child(title("Next stage", 16)).child(label(description)),
    );
  }
  if (stage.kind === "analysis")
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
