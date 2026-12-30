function classify(lines, hunk) {
  return lines.map((line, index) => {
    if (index < hunk) return { line, kind: "header" };
    if (line.startsWith("@@ ")) return { line, kind: "hunk" };
    if (line.startsWith("+")) return { line, kind: "added" };
    if (line.startsWith("-")) return { line, kind: "removed" };
    return { line, kind: "context" };
  });
}

export function unifiedRows(diff) {
  const lines = diff.split("\n");
  if (
    !lines[0].startsWith("--- ") ||
    !lines[1]?.startsWith("+++ ") ||
    !lines[2]?.startsWith("@@ ")
  )
    return [];
  return classify(lines, 2);
}

export function instructionRows({ before, after }) {
  const a = before.split("\n"),
    b = after.split("\n");
  let start = 0,
    endA = a.length,
    endB = b.length;
  while (start < endA && a[start] === b[start]) start++;
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) {
    endA--;
    endB--;
  }
  const removed = new Set(),
    added = new Set();
  for (let i = start; i < endA; i++) removed.add(i);
  for (let j = start; j < endB; j++) added.add(j);

  const width = endB - start + 1;
  const size = (endA - start + 1) * width;
  if (removed.size && added.size && size <= 250000) {
    const lengths = new Uint32Array(size);
    const index = (i, j) => (i - start) * width + j - start;
    for (let i = endA - 1; i >= start; i--)
      for (let j = endB - 1; j >= start; j--)
        lengths[index(i, j)] =
          a[i] === b[j]
            ? 1 + lengths[index(i + 1, j + 1)]
            : Math.max(lengths[index(i + 1, j)], lengths[index(i, j + 1)]);
    let i = start,
      j = start;
    while (i < endA && j < endB) {
      if (a[i] === b[j]) {
        removed.delete(i++);
        added.delete(j++);
      } else if (lengths[index(i + 1, j)] >= lengths[index(i, j + 1)]) i++;
      else j++;
    }
  }
  const mark = (lines, edits, kind, sign) =>
    lines.map((line, i) =>
      edits.has(i)
        ? { kind, line: sign + line }
        : { kind: "context", line: " " + line },
    );
  return {
    before: mark(a, removed, "removed", "-"),
    after: mark(b, added, "added", "+"),
  };
}

export function changedRows(before, after) {
  const pair = instructionRows({ before: before ?? "", after: after ?? "" });
  return [
    ...pair.before.filter((r) => r.kind === "removed"),
    ...pair.after.filter((r) => r.kind === "added"),
  ];
}

export function patchFiles(diff) {
  if (!diff?.startsWith("diff --git ")) return [];
  const files = [];
  for (const raw of diff.split(/\n(?=diff --git )/)) {
    const lines = raw.split("\n");
    const header = lines[0];
    const hunk = lines.findIndex((line) => line.startsWith("@@ "));
    const match = /^diff --git a\/(.+) b\/\1$/.exec(header);
    if (!match) return [];
    if (hunk < 0) {
      const at = lines.indexOf("Binary file changed. Content not shown.");
      if (at < 1) return [];
      files.push({
        name: match[1],
        binary: true,
        created: lines[1].startsWith("new file mode "),
        deleted: lines[1].startsWith("deleted file mode "),
        rows: classify(lines, at),
        hunk: at,
      });
      continue;
    }
    if (!lines[hunk - 1]?.startsWith("+++ ")) return [];
    const rows = classify(lines, hunk);
    const added = rows.filter((row) => row.kind === "added").length;
    const removed = rows.filter((row) => row.kind === "removed").length;
    const created = lines[hunk - 2] === "--- /dev/null";
    const deleted = lines[hunk - 1] === "+++ /dev/null";
    files.push({
      name: match[1],
      added,
      removed,
      created,
      deleted,
      rows,
      hunk,
    });
  }
  return files;
}

export function patchBlocks(rows, start = 0) {
  const blocks = [];
  for (let i = start; i < rows.length; ) {
    const kind = rows[i].kind;
    const lines = [];
    while (rows[i]?.kind === kind && lines.length < 48)
      lines.push(rows[i++].line);
    blocks.push({ kind, value: lines.join("\n") });
  }
  return blocks;
}
