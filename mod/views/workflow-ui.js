import * as host from "herdr";
import { row, stack, text, button, icon, field } from "./shared.js";
import { invalidAttempts } from "../model.js";

export { icon } from "./shared.js";
const { theme } = host;
export const label = (title) => text(title, theme().muted, 13);
export const title = (name, size = 21) =>
  text(name, theme().foreground, size).font_semibold();
export const rule = () => stack().h(1).bg(theme().border);
export function attemptsField(input, inline = false) {
  const error = invalidAttempts(input) ? "Enter a whole number above 0." : null;
  if (inline)
    return row()
      .justify_between()
      .child(text("Maximum attempts").font_medium())
      .child(field(null, input, false, 36, { error }).w(error ? 192 : 66));
  return field("Maximum attempts", input, false, 40, {
    error,
    helper: "Includes the first attempt.",
  });
}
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
export const inset = (v) =>
  v.narrow
    ? 12
    : v.state.data?.activeRevision
      ? 22
      : v.compactWorkflow
        ? 20
        : 36;
export const zoom = () => Number(host.settings?.()?.zoom) || 1;
export function measure(v, key, element) {
  return element.on_size_change((size, cx) => {
    const heights = (v.heights ??= {}),
      height = size.height / zoom();
    if (Math.abs((heights[key] ?? 0) - height) < 1) return;
    heights[key] = height;
    cx.notify();
  });
}
export const stackFields = (v) =>
  (v.workspaceWidth ?? v.panelWidth ?? 820) < 460;
export const split = (v, left, right) =>
  (v.narrow || v.compactWorkflow ? stack() : row().items_start())
    .gap(v.narrow ? 12 : v.state.data?.activeRevision ? 20 : 25)
    .child(left)
    .child(right);
export const steps = ["Basics", "Workflow", "Review"];

export function setupStep(v) {
  const s = v.state;
  if (!s.data || s.picker || s.data.activeRevision || s.selected) return 0;
  if (s.page === "Setup") return 1;
  if (!s.editing) return 0;
  if (s.factoryReview) return 3;
  return v.factoryEdit?.visual?.pane === "basics" ? 1 : 2;
}
export function setupProgress(v, step) {
  const t = theme();
  const brief = v.narrow || (v.panelWidth ?? 820) < 580;
  const progress = row().gap(7);
  steps.forEach((name, i) => {
    const done = i + 1 < step,
      current = i + 1 === step;
    if (i)
      progress.child(
        stack()
          .w(brief ? 9 : 18)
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
    if (!brief || current)
      progress.child(text(name, current ? t.foreground : t.muted));
  });
  return progress;
}

export function viewSwitch(
  v,
  source,
  visualClick,
  sourceClick,
  visualLocked,
  sourceLocked,
) {
  const t = theme();
  const compact = v.narrow || (v.workspaceWidth ?? 820) < 610;
  const toggle = row()
    .flex_nowrap()
    .gap(2)
    .p(3)
    .border_1()
    .border_color(t.input)
    .rounded(9)
    .bg(t.chrome);
  for (const [id, name, asset, current, click, locked] of [
    [
      "Blueprint",
      "Visual",
      source && visualLocked ? "lock" : "visual",
      !source,
      visualClick,
      visualLocked,
    ],
    ["YAML", "Source", "code", source, sourceClick, sourceLocked],
  ]) {
    const color = current ? t.foreground : t.muted;
    const label = row().flex_nowrap().gap(6);
    if (!compact) label.child(icon(asset, color, 14));
    label.child(text(name, color, 13));
    toggle.child(
      button(
        "section-" + id,
        label,
        (cx) => {
          if (!current) click(cx);
        },
        current ? "selected" : "tab",
        !!locked,
      )
        .h(31)
        .px(compact ? 9 : 15)
        .selected(current)
        .accessibility_label(name),
    );
  }
  return toggle;
}
