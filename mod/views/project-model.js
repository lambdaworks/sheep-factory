// Keep navigation for this panel lifetime. Rebuild data and inputs on every switch.
export function projectKey(d) {
  return JSON.stringify([d.projectId, d.root]);
}

export function bookmark(s, run, filter) {
  const view = s.page === "New run" ? s.origin || { page: "Work" } : s;
  const { page, selected, revision, proposal, benchmark, comparison, review } =
    view;
  return {
    page,
    selected,
    revision,
    proposal,
    benchmark,
    comparison,
    review: review && {
      kind: review.kind,
      id: review.id,
      comparison: review.comparison,
    },
    stageIndex: s.stageIndex,
    graph: s.data.graph?.revision,
    filter: page === "Quality" ? { ...filter } : null,
    runKey: run.key,
    tab: run.tab,
  };
}

export function resumeView(saved, d) {
  if (!saved || !d.activeRevision) return null;
  const { page, selected, revision, proposal, benchmark, comparison, review } =
    saved;
  if (revision && !d.revisions.some((r) => r.digest === revision))
    return { page: "Blueprint" };
  if (selected && !d.runs.some((r) => r.runId === selected)) return { page };
  return { page, selected, revision, proposal, benchmark, comparison, review };
}

export function matches(directory, query, current, visited) {
  const needle = query.trim().toLowerCase();
  const local = directory.projects.filter((p) =>
    p.root.toLowerCase().includes(needle),
  );
  const rank = (p) =>
    p.projectId === current
      ? -2
      : !p.available
        ? 1
        : visited.has(projectKey(p))
          ? -1
          : 0;
  local.sort((a, b) => rank(a) - rank(b));
  const remote = (directory.destinations || []).filter((e) =>
    [e.name, e.snapshot.machine, e.target]
      .join(" ")
      .toLowerCase()
      .includes(needle),
  );
  return { local, remote };
}

export function cacheAge(at, now) {
  const minutes = Math.floor((Date.parse(now) - Date.parse(at)) / 60000);
  if (!Number.isFinite(minutes)) return "Time unavailable";
  if (minutes < 0) return "Check destination clock";
  if (!minutes) return "Less than a minute ago";
  if (minutes < 60) return minutes + " min ago";
  if (minutes < 1440) return Math.floor(minutes / 60) + " h ago";
  return Math.floor(minutes / 1440) + " d ago";
}

export function destinationKey(entry) {
  return JSON.stringify([entry.name, entry.projectId, entry.snapshot.identity]);
}
