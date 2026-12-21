import { Button, InputState, Input, Popover } from "gpui-base";
import { theme } from "herdr";
import { button, stack, row, text, note } from "./shared.js";
import { icon, rule } from "./workflow-ui.js";

export function dismissMenu(v, cx) {
  v.state.lastSelector = v.state.menu;
  v.state.menu = null;
  v.selectorFocus?.focus();
  cx.notify();
}

// The toolbar navigates a draft. Stage assignment has a separate control.
export function selector(v, id, label, symbol, items, options = {}) {
  const s = v.state,
    t = theme(),
    open = s.menu === id,
    action = id === "factory-actions";
  const locked = !!(s.pending || options.disabled);
  const trigger = Button.new(id)
    .h(action ? 30 : 34)
    .px(action ? 6 : 10)
    .rounded(6)
    .bg(action && !open ? t.surface : t.raised)
    .text_color(t.foreground)
    .tab_stop(true)
    .disabled(locked)
    .opacity(locked ? 0.48 : 1)
    .cursor_pointer()
    .hover((el) => el.bg(t.selected))
    .accessibility_label(label)
    .tooltip(label);
  if ((open || (!s.menu && s.lastSelector === id)) && v.selectorFocus)
    trigger.track_focus(v.selectorFocus);
  if (open && !action) trigger.border_1().border_color(t.accent);
  if (action) trigger.child(icon("more", t.foreground, 18));
  else {
    const value = text(
      label,
      t.foreground,
      options.worker || options.target ? 14 : 13,
    )
      .font_medium()
      .truncate();
    if (options.target) {
      trigger.h(40);
      value.flex_1();
    } else value.max_w(options.max ?? 140);
    const caption = row().flex_nowrap().gap(8).child(icon(symbol)).child(value);
    if (options.field) {
      trigger.w_full();
      caption.flex_1().justify_between();
    } else if (options.worker) caption.w(132).justify_between();
    trigger.child(caption.child(icon(open ? "up" : "down", t.muted, 14)));
  }
  const pop = Popover.new(id + "-popover")
    .anchor(action || options.right ? "top_right" : "top_left")
    .open(open)
    .on_open_change((show, cx) => {
      if (!show) {
        if (s.menu === id) dismissMenu(v, cx);
        return;
      }
      if (locked) return;
      s.menu = id;
      s.modelPicker = null;
      if (options.search) {
        const input = InputState.new({
          value: "",
          placeholder: options.search,
        });
        v.selectorSearch = input;
        input.on("change", (_event, cx) => cx.notify());
        cx.timer.after(30, () => {
          if (s.menu === id && v.selectorSearch === input) input.focus();
        });
      }
      cx.notify();
    })
    .trigger(trigger);
  if (!open) return pop;
  const menu = stack()
    .gap(3)
    .w(
      Math.min(
        (v.workspaceWidth ?? v.panelWidth ?? 820) - 44,
        options.width ?? 294,
      ),
    )
    .p(6)
    .bg(t.raised)
    .border_1()
    .border_color(t.input)
    .rounded(9)
    .shadow_lg();
  const query = options.search
    ? v.selectorSearch.value().toLowerCase().trim()
    : "";
  if (options.search)
    menu.child(
      row()
        .h(34)
        .bg(t.chrome)
        .rounded(6)
        .px(9)
        .child(icon("search"))
        .child(
          Input.new(v.selectorSearch)
            .flex_1()
            .min_w(0)
            .text_size(13)
            .text_color(t.foreground)
            .bg(t.chrome),
        )
        .child(note("Esc")),
    );
  const list = stack()
    .gap(3)
    .id(id + "-items")
    .max_h(308)
    .overflow_y_scrollbar();
  let count = 0;
  const pinned = [];
  for (const item of items) {
    if (
      query &&
      !item.pinned &&
      ![item.label, item.meta, item.detail]
        .join(" ")
        .toLowerCase()
        .includes(query)
    )
      continue;
    const color = item.danger ? t.ansi1 : item.pinned ? t.accent : t.foreground;
    const line = row().gap(9).flex_1().flex_nowrap();
    if (item.icon)
      line.child(
        icon(
          item.icon,
          item.selected ? t.accent : item.pinned ? color : t.muted,
          15,
        ),
      );
    const main = stack()
      .gap(1)
      .flex_1()
      .child(text(item.label, color, 13).truncate().font_medium());
    if (item.meta) main.child(note(item.meta).font_family("Menlo").truncate());
    line.child(main);
    if (item.detail)
      line.child(
        text(item.detail, item.selected ? t.accent : t.muted, 12)
          .max_w(102)
          .truncate(),
      );
    if (item.selected) line.child(icon("check", t.accent, 13));
    const choice = button(
      item.id,
      line,
      (cx) => {
        dismissMenu(v, cx);
        item.pick(cx);
      },
      item.selected ? "selected" : "",
      locked || item.disabled,
    )
      .w_full()
      .h(item.meta ? 49 : 34)
      .px(9)
      .justify_start()
      .selected(!!item.selected)
      .accessibility_label(item.label)
      .hover((el) => el.bg(t.hover));
    if (item.pinned) pinned.push(choice);
    else {
      list.child(choice);
      count++;
    }
  }
  if (!count) list.child(note(options.empty ?? "No matching files").p(12));
  // Pinned actions stay accessible below long search results.
  menu.child(list);
  if (pinned.length) menu.child(rule());
  for (const choice of pinned) menu.child(choice);
  return pop.content(menu);
}
