import { theme } from "herdr";
import { row, stack, text, note, icon, button } from "./shared.js";
import { rule } from "./workflow-ui.js";

export function workList(items) {
  const card = stack()
    .gap(9)
    .p(14)
    .rounded(9)
    .bg(theme().background)
    .border_1()
    .border_color(theme().border);
  items.forEach((item, i) => {
    if (i) card.child(rule());
    card.child(item);
  });
  return card;
}

export function record(v, title, meta, ...actions) {
  const copy = stack()
    .gap(4)
    .child(text(title, theme().foreground, 14).font_medium());
  const rich = meta && typeof meta !== "string";
  if (meta) copy.child(rich ? meta : note(meta));
  const line = (v.narrow ? stack() : row().flex_nowrap())
    .gap(v.narrow ? 8 : 14)
    .py(4)
    .flex_none();
  if (rich && !v.narrow) line.items_start();
  line.child(v.narrow ? copy : copy.flex_1());
  if (actions.length) {
    const buttons = row().gap(10);
    for (const action of actions) buttons.child(action);
    line.child(buttons);
  }
  return line;
}

export function fact(v, name, value, color) {
  const line = v.narrow ? stack().gap(3) : row().items_start().flex_nowrap();
  const label = note(name);
  const detail = text(value, color);
  return line
    .flex_none()
    .child(v.narrow ? label : label.w(142))
    .child(v.narrow ? detail : detail.flex_1());
}

export function status(name, tone) {
  const t = theme();
  const [symbol, color] = {
    done: ["check", t.ansi2],
    warning: ["error", t.ansi3],
    failed: ["error", t.blocked],
    active: ["progress", t.accent],
    waiting: ["clock", t.ansi3],
    neutral: ["pause", t.muted],
  }[tone];
  return row()
    .flex_nowrap()
    .gap(5)
    .child(icon(symbol, color, 15))
    .child(text(name, color, 12).font_medium());
}

export function tab(id, name, click, selected, disabled = false) {
  return button(id, name, click, selected ? "selected" : "link", disabled)
    .selected(selected)
    .h(31)
    .px(12);
}

export function workFooter(v, hint, actions, stacked = v.narrow) {
  const t = theme();
  const bar = (stacked ? stack() : row().justify_between())
    .min_h(58)
    .flex_none()
    .px(16)
    .py(12)
    .bg(t.chrome)
    .border_t_1()
    .border_color(t.border);
  if (hint) bar.child(stacked ? hint : hint.flex_1());
  return bar.child(actions);
}

export function utcDate(iso) {
  if (!/^\d{4}-\d\d-\d\dT/.test(iso)) return iso;
  const month = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(" ")[
    Number(iso.slice(5, 7)) - 1
  ];
  return Number(iso.slice(8, 10)) + " " + month + " " + iso.slice(0, 4);
}

export function runTime(iso, now) {
  if (!iso) return "";
  if (iso.slice(0, 10) === now.slice(0, 10)) return iso.slice(11, 16) + " UTC";
  if (Date.parse(now.slice(0, 10)) - Date.parse(iso.slice(0, 10)) === 86400000)
    return "Yesterday";
  return utcDate(iso);
}
