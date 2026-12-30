import { div, svg } from "gpui-kit";
import { Button, Input, Textarea, TextView, v_flex, h_flex } from "gpui-base";
import { theme } from "herdr";
import { label, chunkLines, queueLine } from "../model.js";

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
export function markdown(id, value, color = theme().foreground) {
  return TextView.markdown(id, String(value).replace(/!+\[/g, "["))
    .raw_html(false)
    .scrollable(false)
    .selectable(true)
    .text_size(13)
    .text_color(color)
    .w_full()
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
export function button(
  id,
  title,
  click,
  style = "",
  disabled = false,
  key = "",
) {
  const t = theme(),
    primary = style === "primary",
    selected = style === "selected";
  const content = key
    ? h_flex()
        .gap(8)
        .items_center()
        .child(title)
        .child(
          text(key, primary ? t.solid_foreground : t.muted, 11).opacity(
            primary ? 0.6 : 1,
          ),
        )
    : title;
  return Button.new(id)
    .h(style === "link" || style === "selected" ? 28 : 32)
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
    .child(content);
}
const interactions = new WeakMap();
export const armWindow = 3000;
export function armed(v, id) {
  return v.armed?.id === id && Date.now() < v.armed.until;
}
export function setFieldFocus(state, focused) {
  const interaction = interactions.get(state);
  interaction.focused = focused;
  if (!focused) interaction.touched = true;
}

export function trackField(state, touched = false) {
  interactions.set(state, { focused: false, touched });
  for (const event of ["focus", "blur"])
    state.on(event, (_, cx) => {
      setFieldFocus(state, event === "focus");
      cx.notify();
    });
  return state;
}

export function visibleFieldError(state, message) {
  return interactions.get(state)?.touched && message;
}

export function fieldError(message) {
  const color = theme().blocked;
  return row()
    .gap(6)
    .items_start()
    .flex_nowrap()
    .child(icon("error", color, 14).mt(2))
    .child(text(message, color, 13).font_medium().flex_1());
}

export function field(title, state, multi = false, height, feedback) {
  const t = theme();
  const interaction = interactions.get(state);
  const error = visibleFieldError(state, feedback?.error);
  const group = stack().gap(feedback ? 7 : height ? 5 : 8);
  if (title) group.child(height ? text(title, theme().muted, 13) : note(title));
  const input = (multi ? Textarea : Input)
    .new(state)
    .min_w(0)
    .px(9)
    .rounded(6)
    .text_size(13)
    .text_color(t.foreground)
    .bg(t.background)
    .border_1()
    .border_color(
      error ? t.blocked : interaction?.focused ? t.accent : t.input,
    );
  if (height === "auto") input.min_h(62);
  else input.h(height ?? (multi ? 62 : 34));
  if (multi && (feedback || height === "auto"))
    input.py(feedback?.padding ?? 9);
  group.child(input);
  if (error) group.child(fieldError(error));
  if (feedback?.helper) group.child(text(feedback.helper, t.muted, 13));
  return group;
}
export const icon = (name, color = theme().muted, size = 15) => {
  const glyph = svg("mods/sheep-factory/icons/" + name + ".svg")
    .w(size)
    .h(size)
    .flex_none()
    .text_color(color);
  return name === "progress" ? glyph.spin(1200) : glyph;
};

export function projectMark(large = false) {
  const t = theme();
  const size = large ? 45 : 30;
  return row()
    .w(size)
    .h(size)
    .flex_none()
    .rounded(large ? 13 : 8)
    .justify_center()
    .bg(t.raised)
    .accessibility_label("Sheep Factory")
    .child(icon("crown-wave", t.foreground, large ? 32 : 20));
}

export function badge(state) {
  const t = theme();
  const [symbol, color] =
    state === "await_owner" || state === "await_gate"
      ? ["clock", t.ansi3]
      : ["reported", "accepted", "passed"].includes(state)
        ? ["check", t.done]
        : ["failed", "inspection", "blocked", "exhausted"].includes(state)
          ? ["error", t.blocked]
          : ["running", "accepting"].includes(state)
            ? ["progress", t.accent]
            : ["pause", t.muted];
  return row()
    .gap(6)
    .flex_nowrap()
    .child(icon(symbol, color))
    .child(text(label(state), color, 12).font_medium());
}
export function queuedBadge(summary) {
  const t = theme();
  return row()
    .gap(6)
    .flex_nowrap()
    .child(icon("pause", t.muted))
    .child(
      text(
        "Queued  ·  " + queueLine(summary?.queuePosition),
        t.muted,
        12,
      ).font_medium(),
    );
}
export function notice(message, tone = "info", tint) {
  const t = theme();
  const color =
    tint ??
    {
      info: t.accent,
      warning: t.ansi3,
      error: t.blocked,
      success: t.done,
    }[tone];
  return row()
    .flex_none()
    .gap(10)
    .flex_nowrap()
    .px(14)
    .py(12)
    .rounded(7)
    .bg(color.slice(0, 7) + "18")
    .child(icon(tone === "success" ? "check" : tone, color, 16))
    .child(text(message, color).flex_1());
}
export function shortcuts() {
  const t = theme(),
    bar = row().px(15).py(9).bg(t.chrome).flex_none();
  for (const [key, caption] of [
    ["⌘K", "Projects"],
    ["⇧⌘N", "New run"],
    ["⌥⌘1", "Work"],
    ["⌥⌘2", "Factory"],
    ["⌥⌘3", "Improve"],
    ["⌥⌘B", "Back"],
    ["⌘R", "Check now"],
    ["Ctrl+Space", "YAML suggestions"],
  ]) {
    bar.child(
      row()
        .gap(5)
        .flex_nowrap()
        .child(
          text(key, t.foreground, 12)
            .font_family("Menlo")
            .bg(t.raised)
            .border_1()
            .border_color(t.border)
            .px(8)
            .py(4)
            .rounded(5),
        )
        .child(note(caption)),
    );
  }
  return bar;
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
