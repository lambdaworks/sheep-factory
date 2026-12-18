import { div } from "gpui-kit";
import { Button, Input, Textarea, TextView, v_flex, h_flex } from "gpui-base";
import { theme } from "herdr";
import { label, chunkLines } from "../model.js";

export const short = (id) => id?.slice(0, 10) || "Unbound";
export const row = () => h_flex().items_center().flex_wrap().gap(8).min_w(0);
export const stack = () => v_flex().gap(8).flex_none().min_w(0);
export function text(value, color = theme().foreground, size = 13) {
  return div().min_w(0).text_size(size).text_color(color).child(String(value));
}
export function literalText(id, value) {
  const escaped = value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
  return TextView.html(id, "<pre>" + escaped + "</pre>")
    .scrollable(false)
    .selectable(true)
    .min_w(0)
    .flex_none();
}
export function note(value) {
  return text(value, theme().muted, 12);
}
export function heading(value) {
  return text(value, theme().foreground, 17).font_semibold();
}
export function section(title) {
  const t = theme();
  return stack()
    .p(14)
    .rounded(9)
    .bg(t.background)
    .border_1()
    .border_color(t.border)
    .child(text(title, t.muted, 11).font_semibold());
}
export function button(id, title, click, style = "", disabled = false) {
  const t = theme(),
    primary = style === "primary",
    selected = style === "selected";
  return Button.new(id)
    .h(style === "link" || style === "selected" ? 28 : 31)
    .px(11)
    .rounded(6)
    .text_size(12)
    .font_medium()
    .tab_stop(true)
    .bg(
      primary
        ? t.solid
        : selected
          ? t.selected
          : style === "tab"
            ? t.chrome
            : style === "link"
              ? t.surface
              : t.raised,
    )
    .text_color(
      primary
        ? t.solid_foreground
        : style === "danger"
          ? t.ansi1
          : style === "link"
            ? t.muted
            : t.foreground,
    )
    .disabled(disabled)
    .opacity(disabled ? 0.45 : 1)
    .cursor_pointer()
    .hover((s) => s.opacity(0.8))
    .on_click((_e, cx) => {
      if (!disabled) click(cx);
    })
    .child(title);
}
export function field(title, state, multi = false, height) {
  const t = theme();
  const group = stack().gap(height ? 5 : 8);
  if (title) group.child(height ? text(title, theme().muted, 13) : note(title));
  return group.child(
    (multi ? Textarea : Input)
      .new(state)
      .h(height ?? (multi ? 62 : 34))
      .min_w(0)
      .px(9)
      .rounded(6)
      .text_size(13)
      .text_color(t.foreground)
      .bg(t.background)
      .border_1()
      .border_color(t.input),
  );
}
export function badge(state) {
  const t = theme();
  const color =
    state === "accepted"
      ? t.done
      : ["inspection", "exhausted", "failed"].includes(state)
        ? t.blocked
        : state === "await_owner"
          ? t.accent
          : t.foreground;
  return text(label(state), color, 11)
    .font_semibold()
    .bg(t.raised)
    .px(8)
    .py(4)
    .rounded(5);
}
export function path(value, narrow) {
  return note(chunkLines(value, narrow ? 32 : 72).join("\n")).font_family(
    "Menlo",
  );
}
export function controls(v) {
  const s = v.state;
  return !s.pending && s.online && !!s.data;
}
