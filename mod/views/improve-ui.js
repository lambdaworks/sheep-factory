import { theme } from "herdr";
import { row, stack, text, note, heading } from "./shared.js";
import { coloredRows } from "./diff.js";
import { label } from "../model.js";

export function panel(caption) {
  const t = theme();
  const card = stack()
    .gap(10)
    .p(15)
    .rounded(10)
    .border_1()
    .border_color(t.border);
  if (caption) card.child(text(caption, t.muted, 11).font_family("Menlo"));
  return card;
}

export function groupTitle(title, detail) {
  const line = row().justify_between().child(heading(title));
  if (detail) line.child(typeof detail === "string" ? note(detail) : detail);
  return line;
}

export function metrics(v, entries) {
  const narrow = (v.workspaceWidth ?? 632) < 500;
  const line = (narrow ? stack() : row().flex_nowrap().items_stretch())
    .gap(12)
    .flex_none();
  for (const [label, value, hint, color] of entries) {
    const tile = panel().gap(3).py(12);
    if (!narrow) tile.flex_1();
    tile
      .child(text(label, theme().muted, 13).font_medium())
      .child(text(value, color, 28).font_semibold())
      .child(note(hint));
    line.child(tile);
  }
  return line;
}

export function patchCard(path, rows) {
  const t = theme();
  const count = (kind) => rows.filter((row) => row.kind === kind).length;
  return panel()
    .p(11)
    .gap(5)
    .child(
      row()
        .flex_nowrap()
        .child(text(path, t.foreground, 12).font_family("Menlo").flex_1())
        .child(text("+" + count("added"), t.ansi2, 12).font_family("Menlo"))
        .child(text("−" + count("removed"), t.ansi1, 12).font_family("Menlo")),
    )
    .child(coloredRows(rows));
}

export function configurationPair(v, baseline, candidate) {
  const narrow = (v.workspaceWidth ?? 632) < 500;
  const pair = (narrow ? stack() : row().flex_nowrap().items_stretch())
    .gap(12)
    .flex_none();
  for (const [caption, { name, harness }] of [
    ["BASELINE", baseline],
    ["CANDIDATE", candidate],
  ]) {
    const card = panel(caption)
      .gap(6)
      .child(text(name, undefined, 15).font_semibold())
      .child(text(harness.model).font_family("Menlo"))
      .child(note(label(harness.reasoningLevel ?? "default") + " reasoning"));
    pair.child(narrow ? card : card.flex_1().min_w(0));
  }
  return pair;
}

export function quantity(n, unit) {
  return n + " " + unit + (n === 1 ? "" : "s");
}
