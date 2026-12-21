import { caretPoint, advance, pitch } from "./source-layout.js";
import { theme } from "herdr";
import { completeYaml } from "../check.js";
import { icon, row, stack, text, note } from "./shared.js";

// GPUI ranks bindings by the deepest matching context. The native text
// control adds its own context below our wrapper. Include that descendant
// so its newline, indent and movement bindings can't win on depth.
const editorContext = (scope) => `(${scope} || (${scope} > !${scope}))`;
const choices = editorContext("FactoryChoices");
const popupOpen = choices + " || " + editorContext("FactoryPopup");
const keys = {
  "ctrl-space": "FactorySuggest",
  escape: "FactoryDismiss",
  up: "FactoryPrevious",
  down: "FactoryNext",
  tab: "FactoryTab",
  enter: "FactoryInsert",
};
export function bindCompletions(cx) {
  cx.bind_keys(
    Object.entries(keys).map(([keystroke, action]) => ({
      keystroke,
      action,
      context:
        keystroke === "ctrl-space"
          ? popupOpen + " || " + editorContext("FactoryYaml")
          : keystroke === "escape"
            ? popupOpen
            : choices,
    })),
  );
}

export function dismissCompletion(file, cx) {
  file.suggestTimer?.cancel();
  file.suggestTimer = null;
  if (file.completion) {
    file.completion = null;
    cx.notify();
  }
}
function current(file, menu) {
  const editor = file.editor;
  if (!menu || editor !== menu.editor || file.completion !== menu) return false;
  const { start, end } = editor.selected_range();
  return (
    start === end && start === menu.cursor && editor.value() === menu.source
  );
}

export function checkCompletion(file, cx) {
  if (file.completion && !current(file, file.completion))
    dismissCompletion(file, cx);
}

function suggest(v, file, cx, manual) {
  const draft = v.factoryEdit,
    s = v.state;
  dismissCompletion(file, cx);
  if (
    draft?.file !== file ||
    draft.visual ||
    !s.editing ||
    s.factoryReview ||
    s.picker ||
    s.menu ||
    file.current === null ||
    (file.path !== "factory.yaml" && !file.path.endsWith("/automation.md"))
  )
    return;
  const editor = file.editor;
  const { start, end } = editor.selected_range();
  if (start !== end) return;
  const source = editor.value();
  if (!manual && !/[\w./ -]/.test(source[start - 1] ?? "")) return;
  const result = completeYaml(source, start, {
    files: draft.files.filter((f) => f.current !== null).map((f) => f.path),
    section: file.path.endsWith("/automation.md")
      ? "Automations"
      : file.scope?.section,
    stages: (draft.form?.stages ?? s.data.graph?.stages ?? []).map(
      (stage) => stage.name,
    ),
    workers: draft.form?.workers ?? [],
    models: s.catalog?.models ?? [],
  });
  if (!result) return;
  if (
    !manual &&
    ((!result.prefix && result.kind === "keys") ||
      result.items.some((i) => i.label === result.prefix))
  )
    return;
  file.completion = { ...result, source, editor, index: 0 };
  cx.notify();
}

export function queueCompletion(v, file, cx) {
  const editor = file.editor;
  dismissCompletion(file, cx);
  const range = editor.selected_range();
  if (range.start !== range.end) return;
  file.suggestTimer = cx.timer.after(75, (c) => {
    file.suggestTimer = null;
    if (file.editor === editor && range.start === editor.selected_range().start)
      suggest(v, file, c, false);
  });
}
function accept(file, menu, index, cx) {
  if (!current(file, menu)) return dismissCompletion(file, cx);
  const choice = menu.items[index];
  dismissCompletion(file, cx);
  menu.editor.set_selected_range({ start: menu.start, end: menu.end });
  menu.editor.replace(choice.insert);
  menu.editor.focus();
}

function handle(v, file, key, cx) {
  if (key === "ctrl-space") return suggest(v, file, cx, true);
  const menu = file.completion;
  if (!current(file, menu) || key === "escape")
    return dismissCompletion(file, cx);
  if (!menu.items.length) return;
  if (key === "up" || key === "down") {
    const n = menu.items.length;
    menu.index = (menu.index + (key === "up" ? -1 : 1) + n) % n;
    cx.notify();
  } else accept(file, menu, menu.index, cx);
}

function shortcuts() {
  const t = theme();
  const bar = row()
    .flex_nowrap()
    .justify_between()
    .gap(4)
    .px(9)
    .h(32)
    .border_t_1()
    .border_color(t.border);
  for (const [label, action] of [
    ["↑ ↓", "Move"],
    ["Enter or Tab", "Insert"],
    ["Esc", "Close"],
  ]) {
    bar.child(
      row()
        .flex_nowrap()
        .gap(4)
        .child(
          text(label, t.foreground, 11).bg(t.chrome).rounded(4).px(5).py(2),
        )
        .child(text(action, t.muted, 11)),
    );
  }
  return bar;
}

function placement(file, menu, size) {
  const { source, cursor } = menu;
  const line = source.lastIndexOf("\n", cursor - 1) + 1;
  const width = Math.min(316, size.width);
  const point = caretPoint(file.layout, cursor);
  const hit = file.anchor;
  const y = hit?.line === line ? hit.y : point.y - file.offset + pitch / 2;
  const x =
    hit?.line === line ? hit.x + (cursor - hit.cursor) * advance : point.x;
  const left = Math.max(0, Math.min(x, size.width - width));
  const above = y - 18,
    below = size.height - y - 18;
  const count = Math.min(menu.items.length, 4);
  const height = count ? count * 30 + 74 : 44;
  if (y >= 0 && y <= size.height && (above >= height || below >= height))
    return {
      width,
      left,
      top: below >= height ? y + 18 : above - height,
      count,
    };
  return { width, left: 0, count: Math.min(count, size.height < 300 ? 1 : 3) };
}

function popup(file, menu, pos) {
  const t = theme();
  const box = stack()
    .id("yaml-completions")
    .w(pos.width)
    .p(5)
    .gap(0)
    .bg(t.raised)
    .border_1()
    .border_color(t.input)
    .rounded(9)
    .shadow_lg()
    .on_mouse_down_out((_, cx) => dismissCompletion(file, cx))
    .on_mouse_down("left", (_, cx) => cx.stop_propagation());
  if (pos.top !== undefined) box.absolute().left(pos.left).top(pos.top);
  if (!menu.items.length)
    return box.child(
      row()
        .px(9)
        .h(32)
        .child(icon("search"))
        .child(
          text("No matching " + menu.kind)
            .flex_1()
            .truncate(),
        )
        .child(note("Esc")),
    );
  const first = Math.max(
    0,
    Math.min(menu.index - 1, menu.items.length - pos.count),
  );
  for (let i = first; i < first + pos.count; i++) {
    const entry = menu.items[i],
      active = i === menu.index;
    const color = active ? t.accent : t.muted;
    const label = row().gap(0).flex_nowrap().flex_1().font_family("Menlo");
    if (menu.prefix)
      label.child(
        text(entry.label.slice(0, menu.prefix.length), t.accent)
          .font_semibold()
          .truncate(),
      );
    label.child(text(entry.label.slice(menu.prefix.length)).truncate());
    box.child(
      row()
        .id("yaml-option-" + i)
        .flex_nowrap()
        .h(30)
        .px(9)
        .gap(9)
        .rounded(5)
        .bg(active ? t.selected : t.raised)
        .cursor_pointer()
        .hover((e) => e.bg(t.hover))
        .accessibility_label(entry.label + " " + entry.detail)
        .on_mouse_down("left", (_, cx) => {
          cx.stop_propagation();
          accept(file, menu, i, cx);
        })
        .child(icon(entry.icon, color, 15))
        .child(label)
        .child(text(entry.detail, color, 12).flex_none()),
    );
  }
  const hint = menu.items[menu.index].hint;
  const details = row()
    .flex_nowrap()
    .px(9)
    .h(30)
    .child(note(hint).truncate().flex_1().tooltip(hint));
  if (menu.items.length > pos.count)
    details.child(note(menu.index + 1 + " / " + menu.items.length));
  box.child(details);
  if (pos.width >= 280) box.child(shortcuts());
  return box;
}

export function autocomplete(v, file, editor, zoom) {
  const menu = file.completion;
  const host = stack()
    .id("yaml-editor")
    .relative()
    .flex_1()
    .min_h(0)
    .gap(0)
    .key_context(
      !menu
        ? "FactoryYaml"
        : menu.items.length
          ? "FactoryChoices"
          : "FactoryPopup",
    );
  for (const [key, action] of Object.entries(keys)) {
    host.on_action(action, (_, cx) => {
      cx.stop_propagation();
      handle(v, file, key, cx);
    });
  }
  editor.on_window_mouse_up("left", ({ local_position: p, bounds }) => {
    if (
      !p ||
      !bounds ||
      p.x < 0 ||
      p.y < 0 ||
      p.x > bounds.width - 16 * zoom() ||
      p.y > bounds.height
    )
      return;
    const cursor = file.editor.selected_range().start;
    file.anchor = {
      x: p.x / zoom(),
      y: p.y / zoom(),
      cursor,
      line: file.editor.value().lastIndexOf("\n", cursor - 1) + 1,
    };
  });
  host.child(editor);
  if (menu && v.sourceSize)
    host.child(popup(file, menu, placement(file, menu, v.sourceSize)));
  return host;
}
