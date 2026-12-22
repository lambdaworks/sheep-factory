import { label, link, rule, icon, stackFields, zoom } from "./workflow-ui.js";
import { Button, Popover } from "gpui-base";
import { theme } from "herdr";
import {
  button,
  field,
  fieldError,
  visibleFieldError,
  note,
  row,
  stack,
  text,
} from "./shared.js";
import { efforts, modelIssue, planIssues } from "./model-checks.js";

function unavailable(catalog) {
  if (!catalog || catalog.source === "loading")
    return "Reading the local Codex catalog…";
  if (catalog.source === "missing")
    return "Codex was not found. Model IDs are unchecked.";
  if (catalog.source !== "bundled")
    return "Codex catalog unavailable. Model IDs are unchecked.";
}

export function modelSummary(v, body, plan, auth) {
  const catalog = v.state.catalog;
  const reason = unavailable(catalog);
  if (reason) return body.child(note(reason));
  const issues = planIssues(catalog, plan, auth === "api-key");
  for (const issue of issues) body.child(text(issue, theme().blocked, 12));
  body.child(
    note(
      (issues.length
        ? "Bundled Codex catalog"
        : "Model settings match the bundled Codex catalog") +
        " · Account access unchecked",
    ),
  );
}

const pageSize = 5;
const levelName = (key) =>
  key === "off"
    ? "Codex default"
    : key === "xhigh"
      ? "Extra high"
      : key[0].toUpperCase() + key.slice(1);

function changed(v, cx) {
  v.state.notice = "";
  if (v.state.editing && v.factoryEdit) {
    v.factoryEdit.confirm = false;
    v.factoryEdit.diagnostic = null;
    v.factoryEdit.status = "";
  }
  cx.notify();
}

export function chooseModel(v, input, id, cx, { fallback, reasoning } = {}) {
  if (v.state.pending) return;
  if (fallback) fallback.set_value(id === "" ? "codex" : "inherit");
  input.set_value(id ?? "");
  v.state.customModel = false;
  if (!reasoning) v.state.modelPicker = null;
  changed(v, cx);
}

function thinkingChoices(
  v,
  menu,
  settings,
  { reasoning, defaults, workerProfile },
  issue,
) {
  const t = theme(),
    s = v.state;
  const available = s.catalog?.models.find(
    (m) => m.id === settings.model,
  )?.levels;
  const current = reasoning.value();
  const select = (key) => (cx) => {
    reasoning.set_value(key);
    changed(v, cx);
  };
  const levels = row().gap(3).bg(t.chrome).rounded(7).p(3);
  const choices = efforts.filter(
    (key) => !available || available.includes(key),
  );
  const compact = workerProfile && choices.length <= 3 && !stackFields(v);
  if (compact) choices.push("off");
  for (const key of choices) {
    const selected = settings.reasoning === key;
    levels.child(
      button(
        "reasoning-" + key,
        levelName(key),
        select(key),
        selected ? "primary" : "link",
        s.pending,
      )
        .h(27)
        .px(8)
        .flex_auto()
        .selected(selected),
    );
  }
  if (workerProfile) {
    menu.child(rule());
    const heading = row()
      .justify_between()
      .child(text("Thinking").font_semibold());
    heading.child(
      button(
        "reasoning-inherit",
        "↶  Reset",
        select("inherit"),
        "link",
        s.pending || current === "inherit",
      )
        .bg(t.popover)
        .text_color(t.accent)
        .tooltip("Use factory thinking · " + levelName(defaults.reasoning)),
    );
    menu.child(heading);
    if (choices.length) menu.child(levels);
    if (!compact)
      menu.child(
        button(
          "reasoning-off",
          "Codex default",
          select("off"),
          current === "off" ? "selected" : "link",
          s.pending,
        ),
      );
    return;
  }
  menu.child(
    row()
      .justify_between()
      .mt(4)
      .child(text("Thinking").font_semibold())
      .child(
        note(
          (current === "inherit" ? "Factory · " : "") +
            levelName(settings.reasoning),
        ),
      ),
  );
  if (!available || efforts.some((key) => available.includes(key)))
    menu.child(levels);
  const resets = row().gap(4);
  if (defaults)
    resets.child(
      button(
        "reasoning-inherit",
        "Factory · " + levelName(defaults.reasoning),
        select("inherit"),
        current === "inherit" ? "selected" : "link",
        s.pending,
      ),
    );
  resets.child(
    button(
      "reasoning-off",
      "Codex default",
      select("off"),
      current === "off" ? "selected" : "link",
      s.pending,
    ),
  );
  menu.child(resets);
  if (!issue && settings.reasoning !== "off")
    menu.child(note("Higher levels can take longer and use more tokens."));
}

export function optionsHeight(v) {
  const s = v.state;
  const workspace =
    v.heights?.workspace ?? (v.panelHeight ?? 700) / zoom() - 122;
  const notices = s.error || s.notice ? (v.heights?.notices ?? 0) + 14 : 0;
  const selector = (v.workspaceWidth ?? 820) < 560 ? 50 : 0;
  const form = (stackFields(v) ? 218 : 144) + selector;
  return Math.max(150, workspace - notices - form);
}

export function modelField(v, title, input, settings, options = {}) {
  const s = v.state,
    t = theme();
  const { scorer, reasoning, defaults, fallback } = options;
  const id = input.value().trim();
  const local = scorer && id === "herdr-checks-v1";
  const model =
    settings.model || (reasoning ? "Codex default" : "Choose model");
  const inherited = defaults && !id && fallback?.value() !== "codex";
  const overrides = [];
  if (defaults && !inherited) overrides.push("Model");
  if (defaults && reasoning.value() !== "inherit") overrides.push("Thinking");
  const description = [
    title,
    model,
    reasoning && levelName(settings.reasoning),
    defaults &&
      (overrides.length
        ? "Worker override · " + overrides.join(" and ")
        : "Uses factory defaults"),
  ]
    .filter(Boolean)
    .join(" · ");
  const info = unavailable(s.catalog);
  const issue = local || info ? null : modelIssue(s.catalog, settings);
  const models = (s.catalog?.models ?? []).map((m) => m.id);
  if (scorer) models.unshift("herdr-checks-v1");
  const open = s.modelPicker === input;
  const error = visibleFieldError(input, options.error);
  const width =
    options.width ??
    (reasoning && !v.narrow && !v.compactWorkflow
      ? Math.min(450, (v.panelWidth ?? 820) - 439)
      : null);
  const trigger = Button.new("model-trigger")
    .h(options.workerProfile ? 40 : 36)
    .px(12)
    .rounded(8)
    .bg(t.raised)
    .text_color(t.foreground)
    .tab_stop(true)
    .disabled(s.pending)
    .cursor_pointer()
    .hover((el) => el.bg(t.selected))
    .accessibility_label(description)
    .child(
      text(model)
        .font_medium()
        .max_w(width ? Math.max(62, width - 110) : v.narrow ? 120 : 255)
        .truncate(),
    );
  if (!open && error) trigger.border_1().border_color(t.blocked);
  if (reasoning)
    trigger.child(
      text("  │  " + levelName(settings.reasoning), t.foreground, 12)
        .truncate()
        .min_w(0),
    );
  if (overrides.length) trigger.child(text("  ●", t.accent, 10));
  trigger.child(note("  ▾"));
  if (width) trigger.w(width).justify_between();
  const picker = Popover.new("model-picker")
    .anchor(
      options.workerProfile &&
        !stackFields(v) &&
        !(options.inline && v.compactWorkflow)
        ? "top_right"
        : "top_left",
    )
    .open(open)
    .on_open_change((next, cx) => {
      if (s.pending && next) return;
      s.modelPicker = next ? input : null;
      s.modelPage = Math.max(
        0,
        Math.floor(models.indexOf(settings.model) / pageSize),
      );
      s.customModel = !!id && !models.includes(id);
      cx.notify();
    })
    .trigger(trigger);
  if (open) {
    const menu = stack().gap(5);
    const frame = stack()
      .w(stackFields(v) ? 316 : options.workerProfile ? 370 : 392)
      .p(12)
      .rounded(10)
      .bg(t.popover)
      .border_1()
      .border_color(t.border)
      .shadow_lg();
    if (options.workerProfile && !options.inline) {
      frame
        .id("worker-model-options")
        .max_h(optionsHeight(v))
        .overflow_y_scrollbar();
    }
    const head = row().justify_between().child(text("Model").font_semibold());
    if (options.workerProfile && !info) head.child(note("Local Codex catalog"));
    const page = s.modelPage ?? 0;
    if (models.length > pageSize) {
      const pages = Math.ceil(models.length / pageSize);
      const step = (by) => (cx) => {
        s.modelPage = page + by;
        cx.notify();
      };
      head.child(
        row()
          .child(button("models-prev", "‹", step(-1), "link", page === 0))
          .child(note(page + 1 + " / " + pages))
          .child(
            button("models-next", "›", step(1), "link", page + 1 === pages),
          ),
      );
    }
    menu.child(head);
    const choice = (key, name, value, selected) => {
      const caption = row()
        .flex_nowrap()
        .flex_1()
        .child(text(name, t.foreground, 13).flex_1().truncate());
      if (defaults?.model && value === defaults.model)
        caption.child(note("Factory default"));
      if (selected) caption.child(icon("check", t.accent, 14));
      menu.child(
        button(
          "model-" + key,
          caption,
          (cx) => chooseModel(v, input, value, cx, options),
          selected ? "selected" : "link",
          s.pending,
        )
          .w_full()
          .bg(selected ? t.selected : t.popover)
          .hover((el) => el.bg(t.hover))
          .accessibility_label(name)
          .justify_start()
          .selected(!!selected),
      );
    };
    if (defaults)
      choice(
        "inherit",
        "Use factory default · " + (defaults.model || "Codex default"),
        null,
        inherited,
      );
    models
      .slice(page * pageSize, (page + 1) * pageSize)
      .forEach((name, i) => choice(i, name, name, id === name));
    if (reasoning && !options.starter)
      choice("codex", "Codex default", "", !id && !inherited);
    if (s.customModel || (id && !models.includes(id))) {
      menu.child(
        field("Custom model ID", input, false, undefined, {
          error: options.error,
        }),
      );
    } else
      menu.child(
        button(
          "model-custom",
          "Custom model ID…",
          (cx) => {
            s.customModel = true;
            cx.notify();
          },
          "link",
          s.pending,
        )
          .bg(t.popover)
          .text_color(t.accent)
          .justify_start(),
      );
    if (reasoning) thinkingChoices(v, menu, settings, options, issue);
    if (issue) menu.child(text(issue, t.blocked, 12));
    if (info) menu.child(note(info));
    picker.content(frame.child(menu));
  }
  const pane = stack().gap(5);
  if (title) {
    const header = row().justify_between().child(label(title));
    if (!options.inline && defaults && overrides.length)
      header.child(
        link(
          "reset-defaults",
          "Use factory default",
          (cx) => {
            reasoning.set_value("inherit");
            chooseModel(v, input, null, cx, options);
          },
          null,
          s.pending,
        ).h(20),
      );
    else if (!options.inline && defaults) header.child(note("Factory default"));
    pane.child(header);
  }
  const line = row().id("model-hint").tooltip(description).child(picker);
  if (local && options.compact) line.child(note("Local checks"));
  pane.child(line);
  if (!open && error) pane.child(fieldError(error));
  if (local && options.compact) return pane;
  if (local) pane.child(note("Local checks · No model call"));
  else if (!open && info) pane.child(note(info));
  else if (issue && !open && !options.workerProfile)
    pane.child(text(issue, t.blocked, 12));
  return pane;
}
