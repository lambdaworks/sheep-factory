import { hasConflict } from "./factory-model.js";
import { send } from "../bridge.js";
import { newId } from "../model.js";
import { visualChanges } from "./visual-editor.js";

import { completeSource } from "./source-scope.js";
export const value = completeSource;

export function draftInput(d) {
  return {
    source: d.source,
    token: d.token,
    edits: d.files
      .filter((f) => value(f) !== f.content)
      .map((f) => ({ path: f.path, content: value(f) })),
  };
}

function snapshot(d) {
  const { edits } = draftInput(d);
  const patch = visualChanges(d.visual);
  const visual =
    patch.skills.length || Object.keys(patch.changes).length ? patch : null;
  return { edits, visual };
}

export const saveKey = (d) => JSON.stringify(snapshot(d));
export const unsaved = (d) => d.savedKey !== saveKey(d);

// A save owns its original checkout and controls even after navigation.
// Never replace focused inputs, including when a newer edit overtakes a reply.
export function flushDraft(v, cx, after = null, immediate = true) {
  const d = v.factoryEdit,
    s = v.state;
  if (!d || !s.editing || s.factoryReview || !s.data) return false;
  if (hasConflict(v)) return false;
  const data = s.data;
  const current = snapshot(d);
  const key = JSON.stringify(current);
  if (d.saving) {
    if (after) d.after = after;
    return true;
  }
  if (key === d.savedKey && !d.retry) {
    if (d.failure || d.diagnostic !== d.savedDiagnostic) {
      d.failure = d.failedKey = null;
      d.diagnostic = d.savedDiagnostic;
      cx.notify();
    }
    return false;
  }
  if (!immediate) {
    if (d.failedKey === key) return false;
    if (key !== d.waiting) {
      d.waiting = key;
      return false;
    }
  }
  if (s.pending) return false;
  startSave(v, cx, data, d, current, key, after);
  return true;
}

function startSave(v, cx, data, d, current, key, after) {
  const s = v.state;
  const request = d.retry ?? {
    command: "autosaveFactory",
    projectId: data.projectId,
    version: 1,
    requestId: newId(),
    source: d.source,
    token: d.token,
    edits: current.edits,
    visual: current.visual
      ? { ...current.visual, index: d.visual.index }
      : null,
  };
  const savingKey = d.retryKey ?? key;
  d.saving = true;
  d.waiting = d.failedKey = d.failure = null;
  d.after = after;
  cx.notify();
  cx.spawn(async (cx) => {
    try {
      const result = await send(data.root, request);
      d.token = result.token;
      d.savedKey = savingKey;
      d.savedDiagnostic = result.diagnostic;
      d.retry = d.retryKey = null;
      if (v.factoryEdit === d && v.state.data?.projectId === data.projectId)
        v.state.data.factoryDraft = d.token
          ? { token: d.token, source: d.source }
          : null;
      if (saveKey(d) === savingKey) {
        d.diagnostic = result.diagnostic;
        d.status = "";
      }
    } catch (error) {
      if (!error.code) {
        d.retry = request;
        d.retryKey = savingKey;
      } else d.retry = d.retryKey = null;
      d.failure = error.message || "Could not save this draft.";
      d.failedKey = key;
    } finally {
      d.saving = false;
      const next = d.after;
      d.after = null;
      if (!d.failure && unsaved(d)) {
        const latest = snapshot(d);
        startSave(
          v,
          cx,
          data,
          d,
          latest,
          JSON.stringify(latest),
          v.factoryEdit === d && v.state === s ? next : null,
        );
      } else if (v.factoryEdit === d && v.state === s) {
        cx.notify();
        if (!d.failure && s.editing && !s.picker && !s.factoryReview) {
          if (next) next(cx);
        }
      }
    }
  });
}
