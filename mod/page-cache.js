// Every read returns the shared snapshot plus the data of one page. Keep the
// latest page data so navigation renders that page at once instead of a
// loading note, while the read that follows refreshes it.
const limit = 24;

const binding = (d) =>
  d.projectId + "\n" + d.root + "\n" + d.generation + "\n" + d.activeRevision;

// The page data a read for the current state returns, or null when the
// shared snapshot already holds everything the page shows.
export function pageKey(s, filter) {
  if (s.picker) return null;
  if (s.selected) return { key: "detail\n" + s.selected, field: "detail" };
  if (s.page === "Schedules") return null;
  if (s.review || ["Setup", "Improve", "Experiments"].includes(s.page))
    return { key: "improve", field: "improve" };
  if (s.page === "Quality")
    return { key: "quality\n" + JSON.stringify(filter), field: "quality" };
  if (s.page === "Revisions" && !s.revision)
    return { key: "history", field: "history" };
  if (["Blueprint", "Revisions"].includes(s.page) && s.revision)
    return { key: "graph\n" + s.revision, field: "graph" };
  return null;
}

export function remember(s, page, data) {
  const value = page && data[page.field];
  if (!value) return;
  const cache = (s.pageCache ??= new Map());
  cache.delete(page.key);
  cache.set(page.key, { binding: binding(data), value });
  if (cache.size > limit) cache.delete(cache.keys().next().value);
}

// Show cached page data on the current snapshot. A cached run detail is marked
// so the fresh read does not report its newer version as a change.
export function recall(s, page) {
  const entry = page && s.data && s.pageCache?.get(page.key);
  if (!entry || entry.binding !== binding(s.data)) return false;
  const current = s.data[page.field];
  if (
    current === entry.value ||
    (page.field === "detail" && current?.runId === s.selected) ||
    (page.field === "graph" && current?.revision === s.revision) ||
    (["improve", "history"].includes(page.field) && current)
  )
    return false;
  s.data = {
    ...s.data,
    [page.field]:
      page.field === "detail" ? { ...entry.value, cached: true } : entry.value,
  };
  return true;
}
