import { svg } from "gpui-kit";
import { theme } from "herdr";
import { row, stack, text, button } from "./shared.js";

export const icon = (name, color = theme().muted, size = 15) =>
  svg("mods/herdr-factory/icons/" + name + ".svg")
    .w(size)
    .h(size)
    .flex_none()
    .text_color(color);
export const label = (title) => text(title, theme().muted, 13);
export const title = (name, size = 21) =>
  text(name, theme().foreground, size).font_semibold();
export const rule = () => stack().h(1).bg(theme().border);
export const action = (id, caption, click, disabled = false) =>
  button(id, caption, click, "primary", disabled).px(18).h(38).text_size(13);
export function link(
  id,
  name,
  click,
  symbol,
  disabled = false,
  color = theme().accent,
) {
  const content = row().gap(7);
  if (symbol) content.child(icon(symbol, color, 14));
  content.child(text(name, color, 13));
  return button(id, content, click, "link", disabled).px(0).h(28);
}
export const inset = (v) => (v.narrow ? 12 : v.compactWorkflow ? 20 : 36);
export const split = (v, left, right) =>
  (v.narrow || v.compactWorkflow ? stack() : row().items_start())
    .gap(v.narrow ? 12 : 25)
    .child(left)
    .child(right);
export const steps = ["Basics", "Workflow", "Review"];

export function setupStep(v) {
  const s = v.state;
  if (!s.data || s.picker || s.data.activeRevision || s.selected) return 0;
  if (s.page === "Setup" && s.setup !== "demo") return 1;
  if (!s.editing) return 0;
  if (s.factoryReview) return 3;
  return v.factoryEdit?.visual?.pane === "basics" ? 1 : 2;
}
export function setupProgress(v, step) {
  const t = theme();
  const progress = row().gap(7);
  steps.forEach((name, i) => {
    const done = i + 1 < step,
      current = i + 1 === step;
    if (i)
      progress.child(
        stack()
          .w(v.narrow ? 9 : 18)
          .h(2)
          .bg(t.border),
      );
    progress.child(
      text(
        done ? "✓" : i + 1,
        done ? t.ansi2 : current ? t.solid_foreground : t.muted,
        12,
      )
        .w(20)
        .h(20)
        .flex()
        .items_center()
        .justify_center()
        .rounded(10)
        .bg(done ? t.ansi2.slice(0, 7) + "22" : current ? t.solid : t.raised),
    );
    if (!v.narrow || current)
      progress.child(text(name, current ? t.foreground : t.muted));
  });
  return progress;
}
