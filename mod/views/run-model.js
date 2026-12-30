import { patchFiles } from "./diff-model.js";

export function reviewKey(r) {
  if (!r) return null;
  return JSON.stringify([
    r.runId,
    r.attempt,
    r.candidate?.digest,
    r.pendingGate?.gateId,
    r.entry && r.state,
    r.gate?.gateId,
    r.gate?.candidateDigest,
    r.gate?.evidenceDigest,
    r.gate && r.version,
    r.issue,
  ]);
}

export function canDecide(r, action) {
  if (action === "close") return ["inspection", "canceling"].includes(r?.state);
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
      r.check?.skipped
        ? "No automated checks"
        : r.check?.empty
          ? "No tests found"
          : "Tests failed",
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
  if (r.task?.files && r.regression?.exit !== 1)
    return "Base failure not reproduced";
  const failed = checkSummary(r).find((item) => item.ok === false);
  return failed?.title || null;
}

export function runView(r) {
  const files = patchFiles(r?.candidate?.diff);
  for (const file of files) {
    if (file.binary && !file.deleted && /\.png$/i.test(file.name))
      file.preview = {
        id: "patch:" + r.candidate.digest + ":" + file.name,
        name: file.name.split("/").at(-1),
        path: file.name,
        description: file.name,
        type: "png",
        attempt: r.attempt,
      };
  }
  return {
    key: reviewKey(r),
    questionRun: r?.pendingGate ? r.runId : null,
    files,
    rows: files.flatMap((file) => file.rows),
    file: 0,
    tab: r?.pendingGate
      ? "gate"
      : r?.state === "reported"
        ? "report"
        : r?.state === "accepted"
          ? "retained"
          : r?.state === "inspection"
            ? "inspection"
            : r?.state === "running" || r?.state === "canceling"
              ? "progress"
              : "patch",
    artifact: null,
    raw: false,
    reading: false,
    action: null,
  };
}
