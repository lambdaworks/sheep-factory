import { suggestions, harnessLevels } from "../check.js";
import { label, link, rule, icon, stackFields, zoom } from "./workflow-ui.js";
import {
  Button,
  InputState,
  Popover,
  Scrollbar,
  ScrollHandle,
} from "gpui-base";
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
import { searchRow } from "./selector.js";

function unavailable(catalog) {
  if (!catalog || catalog.source === "loading")
    return "Reading the local Codex catalog…";
  if (catalog.source === "missing")
    return "Codex was not found. Model IDs are unchecked.";
  if (catalog.source !== "bundled")
    return "Codex catalog unavailable. Model IDs are unchecked.";
}

export function modelSummary(v, body, plan, api) {
  if (plan.stages.every((stage) => stage.harness && stage.harness !== "codex"))
    return;
  const catalog = v.state.catalog;
  const reason = unavailable(catalog);
  if (reason) return body.child(note(reason));
  const issues = planIssues(catalog, plan, api);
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

export function initModelSearch(v) {
  v.modelScroll = ScrollHandle.new();
  const search = InputState.new({ placeholder: "Search models…" });
  search.on("change", (_e, cx) => {
    v.modelScroll.scroll_to_item(0);
    cx.notify();
  });
  v.modelSearch = search;
}

function searchModels(v) {
  const search = v.modelSearch;
  if (!search.value()) return searchRow(search);
  const clear = button(
    "clear-model-search",
    icon("clear"),
    (cx) => {
      search.set_value("");
      v.modelScroll.scroll_to_item(0);
      search.focus();
      cx.notify();
    },
    "link",
  )
    .w(24)
    .px(0)
    .bg(theme().chrome)
    .accessibility_label("Clear model search");
  return searchRow(search, clear);
}

const levelName = (key) =>
  key === "off"
    ? "Default"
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
  const available = settings.harness
    ? undefined
    : s.catalog?.models.find((m) => m.id === settings.model)?.levels;
  const current = reasoning.value();
  const select = (key) => (cx) => {
    reasoning.set_value(key);
    changed(v, cx);
  };
  const levels = row().gap(3).bg(t.chrome).rounded(7).p(3);
  const choices = settings.harness
    ? [...harnessLevels[settings.harness]]
    : efforts.filter((key) => !available || available.includes(key));
  const compact = workerProfile && choices.length <= (stackFields(v) ? 3 : 4);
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
        .bg(selected ? t.solid : t.chrome)
        .px(choices.length > 4 ? 4 : 8)
        .flex_auto()
        .selected(selected),
    );
  }
  if (workerProfile) {
    menu.child(rule());
    const heading = row()
      .justify_between()
      .child(text("Thinking").font_semibold());
    if (defaults)
      heading.child(
        button(
          "reasoning-inherit",
          row().gap(7).child(icon("reset", t.accent)).child("Reset"),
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
          settings.harness ? "Harness default" : "Codex default",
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
      settings.harness ? "Harness default" : "Codex default",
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
  const tabs = 31 + 14;
  const form = (stackFields(v) ? 218 : 144) + selector + tabs;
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
  const other = settings.harness;
  const info = other ? null : unavailable(s.catalog);
  const issue = local || info ? null : modelIssue(s.catalog, settings);
  const models = other
    ? [...suggestions[other]]
    : (s.catalog?.models ?? []).map((m) => m.id);
  if (scorer) models.unshift("herdr-checks-v1");
  const allowCodex = !other && reasoning && !options.starter;
  const loading = !other && (!s.catalog || s.catalog.source === "loading");
  const custom = !loading && !!id && !models.includes(id);
  const open = s.modelPicker === input;
  if (open && custom) s.customModel = true;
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
    .accessibility_label(description);
  const value = row()
    .gap(11)
    .flex_nowrap()
    .min_w(0)
    .child(
      text(model)
        .font_medium()
        .max_w(width ? Math.max(62, width - 110) : v.narrow ? 120 : 255)
        .truncate(),
    );
  if (open || error)
    trigger.border_1().border_color(open ? t.accent : t.blocked);
  if (reasoning)
    value
      .child(stack().w(1).h(14).flex_none().bg(t.muted))
      .child(
        text(levelName(settings.reasoning), t.foreground, 12)
          .truncate()
          .min_w(0),
      );
  if (overrides.length)
    value.child(stack().w(7).h(7).flex_none().rounded(4).bg(t.accent));
  trigger.child(value).child(
    row()
      .flex_none()
      .pl(11)
      .child(icon(open ? "up" : "down", t.muted, 14)),
  );
  if (width) trigger.w(width).justify_between();
  const worker = options.workerProfile && !options.inline;
  const below = worker
    ? optionsHeight(v)
    : (v.panelHeight ?? 700) / zoom() - 32;
  const above = worker && stackFields(v) && below < 280;
  const right =
    options.workerProfile &&
    !stackFields(v) &&
    !(options.inline && v.compactWorkflow);
  const picker = Popover.new("model-picker")
    .anchor(above ? "bottom_left" : right ? "top_right" : "top_left")
    .open(open)
    .on_open_change((next, cx) => {
      if (!next) {
        if (s.modelPicker === input) s.modelPicker = null;
        return cx.notify();
      }
      if (s.pending) return;
      s.modelPicker = input;
      const search = v.modelSearch;
      if (search.value()) search.set_value("");
      const selected =
        !id && !inherited && allowCodex ? models.length : models.indexOf(id);
      v.modelScroll.scroll_to_item(
        selected < 0 ? 0 : selected + (defaults ? 1 : 0),
      );
      s.customModel = custom;
      cx.timer.after(30, () => {
        if (v.state === s && s.modelPicker === input) search.focus();
      });
      cx.notify();
    })
    .trigger(trigger);
  if (open) {
    const query = v.modelSearch.value().trim().toLowerCase();
    const results = models.filter((name) => name.toLowerCase().includes(query));
    const height = above ? 320 : below;
    const visibleRows = height < 280 ? 2 : height < 350 ? 3 : 6;
    const frame = stack()
      .w(stackFields(v) ? 316 : Math.max(370, (right && width) || 0))
      .max_h(height)
      .gap(3)
      .p(12)
      .rounded(10)
      .bg(t.popover)
      .border_1()
      .border_color(t.border)
      .shadow_lg();
    const header = stack().gap(3);
    if (height >= 280) {
      const head = row()
        .min_h(28)
        .justify_between()
        .child(text("Model", t.foreground, 16).font_semibold());
      if (!info)
        head.child(note(other ? "Suggested models" : "Local Codex catalog"));
      header.child(head);
    }
    frame.child(header.child(searchModels(v)));
    const rows =
      results.length + (query ? 0 : Number(!!defaults) + Number(!!allowCodex));
    const scrolls = rows > visibleRows;
    const list = stack()
      .id("model-results")
      .gap(3)
      .pr(scrolls ? 14 : 0)
      .flex_initial()
      .min_h(28)
      .overflow_y_scroll()
      .track_scroll(v.modelScroll);
    const choice = (key, name, value, selected) => {
      const caption = row()
        .flex_nowrap()
        .flex_1()
        .child(text(name, t.foreground, 13).flex_1().truncate());
      if (defaults?.model && value === defaults.model)
        caption.child(note("Factory default"));
      if (selected) caption.child(icon("check", t.accent, 14));
      list.child(
        stack()
          .h(28)
          .child(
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
          ),
      );
    };
    if (defaults && !query)
      choice(
        "inherit",
        "Follow factory default · " + (defaults.model || "Codex default"),
        null,
        inherited,
      );
    results.forEach((name, i) => choice(i, name, name, id === name));
    if (query && !results.length)
      list.child(
        row()
          .h(v.compactWorkflow ? 28 : 63)
          .justify_center()
          .child(note("No matching models")),
      );
    if (!query && allowCodex)
      choice("codex", "Codex default", "", !id && !inherited);
    if (query || models.length || defaults || allowCodex) {
      const box = stack()
        .relative()
        .gap(0)
        .flex_initial()
        .min_h(28)
        .max_h(visibleRows * 31 - 3)
        .child(list);
      if (scrolls)
        box.child(
          Scrollbar.vertical("model-results")
            .absolute()
            .inset_0()
            .mode("always"),
        );
      frame.child(box);
    }
    const menu = stack().gap(3);
    if (s.customModel || custom) {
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
    if (height < 200 || info || issue || s.customModel || custom)
      frame.id("model-options").overflow_y_scrollbar();
    picker.content(frame.child(menu));
  }
  const pane = stack().gap(5);
  if (title) {
    const header = row().justify_between().child(label(title));
    if (!options.inline && !s.workerExecution && defaults && overrides.length)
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
    else if (!options.inline && !s.workerExecution && defaults)
      header.child(note("Factory default"));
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
