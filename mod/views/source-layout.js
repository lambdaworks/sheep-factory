// Desktop exposes UTF-16 ranges but no line rectangles. Keep completion,
// diagnostics and the scroll rail on the same 13px Menlo display grid.
export const margin = 12,
  pitch = 21,
  advance = 7.83;
export function sourceLayout(source, width) {
  const lines = source.split("\n");
  const gutter =
    margin + 30 + Math.max(0, String(lines.length).length - 2) * advance;
  const columns = Math.max(1, Math.floor((width - gutter - 8) / advance));
  const rows = [];
  let top = 0,
    start = 0;
  for (const text of lines) {
    const breaks = [0];
    let from = 0;
    const indent = Math.min(
      Math.floor(columns / 2),
      Math.max(0, text.search(/\S/)),
    );
    while (text.length - from > columns - (from ? indent : 0)) {
      const end = from + columns - (from ? indent : 0);
      const space = text.slice(from, end + 1).lastIndexOf(" ") + from;
      from = space > from + (from ? 0 : indent) ? space + 1 : end;
      breaks.push(from);
    }
    const height = pitch * breaks.length;
    rows.push({ text, start, top, height, breaks, indent });
    top += height;
    start += text.length + 1;
  }
  return { rows, gutter, height: top, width, source };
}

export function caretPoint(layout, offset) {
  const line = layout.rows.findLastIndex((r) => r.start <= offset);
  const row = layout.rows[line];
  const column = offset - row.start;
  const i = row.breaks.findLastIndex((n) => n <= column);
  return {
    line: line + 1,
    x:
      layout.gutter + advance * (column - row.breaks[i] + (i ? row.indent : 0)),
    y: row.top + pitch * i,
  };
}

export function direction(row, offset, height) {
  if (!row) return null;
  if (row.top < offset) return "up";
  if (row.top + Math.min(row.height, pitch) > offset + height) return "down";
  return null;
}

// Group by logical line, keeping even a single error visible in a long file.
export function segments(rows, offset, height, issues) {
  const count = Math.max(1, Math.min(rows.length, Math.floor(height / 5)));
  const parts = [];
  for (let i = 0; i < count; i++) {
    const first = Math.floor((i * rows.length) / count);
    const end = Math.floor(((i + 1) * rows.length) / count);
    parts.push({
      first,
      end,
      visible:
        rows[first].top < offset + height &&
        rows[end - 1].top + rows[end - 1].height > offset,
      errors: issues.filter((p) => p.line > first && p.line <= end),
    });
  }
  return parts;
}
