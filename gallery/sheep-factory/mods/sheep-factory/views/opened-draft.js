export const binding = (d) =>
  d.projectId + "\n" + d.root + "\n" + d.generation + "\n" + d.activeRevision;

export const token = (d) => d.factoryDraft?.token ?? null;

export function draftReady(s) {
  const saved = s.openDraft;
  return !!(
    saved &&
    s.data &&
    saved.binding === binding(s.data) &&
    saved.source === s.data.repository?.source &&
    (saved.result.token ?? null) === token(s.data)
  );
}

export function takeDraft(s) {
  if (!draftReady(s)) return undefined;
  const { result, key } = s.openDraft;
  s.openDraft = null;
  s.warmed.delete(key);
  return result;
}
