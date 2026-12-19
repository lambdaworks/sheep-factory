// A restore can activate the same digest twice. The binding and the switch
// events are authoritative for generations, independently of import order.
export function generations({ activeRevision, generation, history = [] }) {
  const byNumber = new Map();
  if (activeRevision)
    byNumber.set(generation, { generation, digest: activeRevision });
  for (const event of history) {
    if (event.kind === "reject" || event.generation > generation) continue;
    const n = event.generation;
    if (!byNumber.has(n))
      byNumber.set(n, { generation: n, digest: event.revision });
    const row = byNumber.get(n);
    if (row.digest === event.revision) row.kind = event.kind;
    if (n > 1 && !byNumber.has(n - 1))
      byNumber.set(n - 1, { generation: n - 1, digest: event.previous });
  }
  return [...byNumber.values()].sort((a, b) => b.generation - a.generation);
}

export function hasConflict(v) {
  const d = v.factoryEdit,
    s = v.state;
  return !!(
    s.editing &&
    s.data &&
    d &&
    !d.saving &&
    !d.retry &&
    (s.data.factoryDraft?.token ?? null) !== d.token
  );
}
export function showingConflict(v) {
  return (
    hasConflict(v) &&
    !v.state.factoryReview &&
    !v.factoryEdit.keepLocal &&
    !!v.state.data.activeRevision
  );
}

export function editSummary(form, edits, patch) {
  const groups = new Set();
  for (const edit of edits) {
    const path = edit.path;
    if (path.includes("skills/")) groups.add("skill:" + path);
    else if (path.startsWith("workers/")) groups.add("worker:" + path);
    else if (form?.stages.some((stage) => stage.promptFile === path))
      groups.add("prompt:" + path);
    else if (path.startsWith("scorers/")) groups.add("setting:" + path);
    else groups.add("file:" + path);
  }
  for (const key of Object.keys(patch.changes)) {
    const index = Number(key.split(".")[0]);
    const worker = form.workers.find((w) => key.startsWith(w.prefix));
    if (key.endsWith(".prompt"))
      groups.add("prompt:" + (form.stages[index]?.promptFile || key));
    else if (key.endsWith(".outputs")) groups.add("stage:" + index);
    else if (worker) groups.add("worker:" + worker.file);
    else groups.add("setting:" + key);
  }
  for (const skill of patch.skills)
    groups.add(
      "skill:" +
        (skill.worker ? "workers/" + skill.worker + "/" : "") +
        "skills/" +
        skill.name +
        "/SKILL.md",
    );
  const categories = new Set([...groups].map((key) => key.split(":")[0]));
  if (categories.size !== 1) return "Draft changes";
  return (
    groups.size +
    " " +
    [...categories][0] +
    (groups.size === 1 ? "" : "s") +
    " changed"
  );
}
