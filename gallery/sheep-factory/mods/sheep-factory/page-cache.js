import { pages } from "./bridge.js";
import { overview } from "./model.js";
import { binding, draftReady, token } from "./views/opened-draft.js";

const limit = 24;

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

const canRead = (d) =>
  !!d?.activeRevision && d.graph?.revision === d.activeRevision;

export async function loadPage(s, page, filter) {
  if (!page || page.field === "graph" || !canRead(s.data)) return null;
  const parts = {
    detail: { detail: s.selected },
    improve: { improve: true },
    history: { history: true },
    quality: { quality: filter },
  };
  const before = binding(s.data);
  const result = await pages(s.location.cwd, parts[page.field]);
  if (binding(result) !== before || binding(s.data) !== before) return null;
  const {
    improve,
    quality,
    history,
    eventRows,
    eventTriggers,
    interruptedSave,
    ...shared
  } = s.data;
  return {
    ...shared,
    ...(result.changes !== undefined && { changes: result.changes }),
    detail: null,
    [page.field]: result[page.field],
  };
}

function missing(s, filter, editing) {
  const d = s.data,
    parts = {},
    keys = [];
  const at = binding(d);
  const want = (name, add) => {
    const key = at + "\n" + name;
    if (s.warmed.has(key)) return;
    keys.push(key);
    add(key);
  };
  const cached = (key) => {
    const entry = s.pageCache?.get(key);
    return entry?.binding === at ? entry.value : null;
  };
  for (const field of ["improve", "history"])
    if (!cached(field)) want(field, () => (parts[field] = true));
  const quality = "quality\n" + JSON.stringify(filter);
  if (!cached(quality)) want(quality, () => (parts.quality = filter));
  const { decisions, recent } = overview(d);
  for (const { runId, version } of [...decisions, ...recent].slice(0, 5))
    if (cached("detail\n" + runId)?.version !== version)
      want("detail\n" + runId + "\n" + version, () =>
        (parts.details ??= []).push(runId),
      );
  if (!editing && d.graph.ready && !draftReady(s))
    want(["draft", token(d), d.repository?.source].join("\n"), (key) => {
      parts.draft = d.activeRevision;
      parts.draftKey = key;
    });
  return { parts, keys };
}

export function warmPages(v, cx) {
  const s = v.state;
  if (s.warming || s.picker || !canRead(s.data)) return;
  s.warmed ??= new Set();
  const filter = v.filter;
  const { parts, keys } = missing(s, filter, !!v.factoryEdit);
  if (!keys.length) return;
  const { draftKey, ...request } = parts;
  const at = binding(s.data),
    source = s.data.repository?.source,
    writes = s.writes;
  for (const key of keys) s.warmed.add(key);
  s.warming = true;
  cx.spawn(async (cx) => {
    try {
      const result = await pages(s.location.cwd, request);
      if (s !== v.state || s.writes !== writes || binding(result) !== at) {
        for (const key of keys) s.warmed.delete(key);
        return;
      }
      const store = (key, field, value) => {
        const entry = s.pageCache?.get(key);
        const newer =
          entry?.binding === at &&
          (field !== "detail" || entry.value.version >= value.version);
        if (value && !newer)
          remember(s, { key, field }, { ...result, [field]: value });
      };
      store("improve", "improve", result.improve);
      store("history", "history", result.history);
      store("quality\n" + JSON.stringify(filter), "quality", result.quality);
      for (const run of result.details ?? [])
        store("detail\n" + run.runId, "detail", run);
      if (result.draft && !v.factoryEdit)
        s.openDraft = {
          binding: at,
          source,
          key: draftKey,
          result: result.draft,
        };
      const page = pageKey(s, v.filter);
      if (s.loading && page && !s.data[page.field] && recall(s, page))
        cx.notify();
    } catch {
    } finally {
      s.warming = false;
    }
  });
}
