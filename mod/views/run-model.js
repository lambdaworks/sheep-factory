// Identity for local view state. Only the server decides whether a gate is open.
export function reviewKey(r) {
  if (!r) return null;
  return JSON.stringify([
    r.runId,
    r.attempt,
    r.candidate?.digest,
    r.gate?.gateId,
    r.gate?.candidateDigest,
    r.gate?.evidenceDigest,
    r.gate && r.version,
    r.issue,
  ]);
}

export function canDecide(r, action) {
  if (
    !r?.gate?.gateId ||
    !r.gate.candidateDigest ||
    !r.gate.evidenceDigest ||
    !["await_owner", "exhausted"].includes(r.state)
  )
    return false;
  if (action === "discard") return true;
  if (
    r.state !== "await_owner" ||
    r.issue ||
    !r.candidate ||
    r.gate.candidateDigest !== r.candidate.digest
  )
    return false;
  return action === "rework" || (action === "accept" && !!r.canAccept);
}

export function checkSummary(r) {
  const blocking = r.review?.findings.filter(
    (f) => f.severity === "blocking",
  ).length;
  return [
    [
      "regression",
      r.regression,
      r.regression?.exit === 1 ? true : null,
      "Failure reproduced",
      "Also passes on base",
    ],
    [
      "check",
      r.check,
      r.check?.empty ? null : r.check?.exit === 0,
      "Tests passed",
      r.check?.empty ? "No tests found" : "Tests failed",
    ],
    [
      "review",
      r.review,
      blocking === 0,
      "No blocking findings",
      blocking + " blocking finding" + (blocking === 1 ? "" : "s"),
    ],
  ]
    .filter(([, result]) => result)
    .map(([key, , ok, yes, no]) => ({ key, ok, title: ok ? yes : no }));
}

export function acceptanceBlocker(r) {
  if (r.issue) return r.issue;
  const failed = checkSummary(r).find((item) => item.ok === false);
  return failed?.title || null;
}

// Group only unambiguous Git text patches. Unrecognized output opens verbatim.
export function patchFiles(diff) {
  if (!diff?.startsWith("diff --git ")) return [];
  const files = [];
  for (const raw of diff.split(/\n(?=diff --git )/)) {
    const lines = raw.split("\n");
    const header = lines[0];
    const hunk = lines.findIndex((line) => line.startsWith("@@ "));
    const match = /^diff --git a\/(.+) b\/\1$/.exec(header);
    if (!match || hunk < 0 || !lines[hunk - 1]?.startsWith("+++ ")) return [];
    const rows = lines.map((line, index) => {
      if (index < hunk) return { line, kind: "header" };
      if (line.startsWith("@@ ")) return { line, kind: "hunk" };
      if (line.startsWith("+")) return { line, kind: "added" };
      if (line.startsWith("-")) return { line, kind: "removed" };
      return { line, kind: "context" };
    });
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

// Group consecutive lines to keep long patches cheap to lay out in the page.
export function patchBlocks(rows, start = 0) {
  const blocks = [];
  for (let i = start; i < rows.length;) {
    const kind = rows[i].kind;
    const lines = [];
    while (rows[i]?.kind === kind && lines.length < 48)
      lines.push(rows[i++].line);
    blocks.push({ kind, value: lines.join("\n") });
  }
  return blocks;
}

export function runView(r) {
  const files = patchFiles(r?.candidate?.diff);
  return {
    key: reviewKey(r),
    files,
    rows: files.flatMap((file) => file.rows),
    file: 0,
    tab: "patch",
    raw: false,
    action: null,
  };
}
