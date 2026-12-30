import { theme } from "herdr";
import { patchBlocks, patchFiles, unifiedRows } from "./diff-model.js";
import { literalText, stack, text } from "./shared.js";

export function coloredRows(rows, start = 0) {
  const t = theme();

  const colors = {
    header: t.muted,
    hunk: t.ansi4,
    added: t.ansi2,
    removed: t.ansi1,
    context: t.foreground,
  };
  const lines = stack().gap(0).py(6);
  for (const { kind, value } of patchBlocks(rows, start)) {
    const color = colors[kind];
    const content = text(value || " ", color, 12)
      .font_family("Menlo")
      .w_full()
      .flex_none()
      .px(12);
    if (kind === "added" || kind === "removed" || kind === "hunk")
      content.bg(color.slice(0, 7) + "16");
    lines.child(content);
  }
  return lines;
}

export function diffText(id, diff) {
  const rows = diff.startsWith("diff --git ")
    ? patchFiles(diff).flatMap((file) => file.rows)
    : unifiedRows(diff);
  return rows.length ? coloredRows(rows) : literalText(id, diff);
}
