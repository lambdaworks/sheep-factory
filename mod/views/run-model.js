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
      r.regression?.exit === 1,
      "Failure reproduced",
      "Failure not reproduced",
    ],
    ["check", r.check, r.check?.exit === 0, "Tests passed", "Tests failed"],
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
    const body = lines.slice(hunk);
    const added = body.filter((line) => line.startsWith("+")).length;
    const removed = body.filter((line) => line.startsWith("-")).length;
    const created = lines[hunk - 2] === "--- /dev/null";
    const deleted = lines[hunk - 1] === "+++ /dev/null";
    files.push({ name: match[1], added, removed, created, deleted, raw, body });
  }
  return files;
}

export function runView(r) {
  return {
    key: reviewKey(r),
    files: patchFiles(r?.candidate?.diff),
    file: 0,
    tab: "patch",
    raw: false,
    action: null,
  };
}
