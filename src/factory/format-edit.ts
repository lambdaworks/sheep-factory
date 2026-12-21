import { parseDocument, visit } from "yaml";

// A whole-document YAML render normalizes unrelated quotes and spacing.
// Replace only changed scalar ranges when the surrounding structure is intact.
export function formatEdit(original: string, rendered: string) {
  const source = parseDocument(original, { stringKeys: true });
  const updated = parseDocument(rendered, { stringKeys: true });
  const values = (doc: typeof source) => {
    const list: { value: unknown; start: number; end: number }[] = [];
    visit(doc, {
      Scalar(_, node) {
        if (node.range)
          list.push({
            value: node.value,
            start: node.range[0],
            end: node.range[1],
          });
      },
    });
    return list;
  };
  const before = values(source),
    after = values(updated);
  const eol = original.includes("\r\n") ? "\r\n" : "\n";
  const fallback = rendered.replaceAll("\n", eol);
  if (before.length !== after.length) return fallback;
  let candidate = original;
  for (let i = before.length - 1; i >= 0; i--) {
    const a = before[i]!,
      b = after[i]!;
    if (Object.is(a.value, b.value)) continue;
    candidate =
      candidate.slice(0, a.start) +
      rendered.slice(b.start, b.end).replaceAll("\n", eol) +
      candidate.slice(a.end);
  }
  const result = parseDocument(candidate, { stringKeys: true });
  return !result.errors.length &&
    !result.warnings.length &&
    JSON.stringify(result.toJS()) === JSON.stringify(updated.toJS())
    ? candidate
    : fallback;
}
