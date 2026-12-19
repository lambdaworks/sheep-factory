import { read } from "./bridge.js";
import { active } from "./model.js";

function sameBinding(a, b) {
  return (
    a.projectId === b.projectId &&
    a.root === b.root &&
    a.generation === b.generation &&
    a.activeRevision === b.activeRevision
  );
}

// The controller creates a new state on every checkout switch. Share a
// speculative read with the first click, but never reuse it after a write.
function fetchRows(s) {
  if (!s.scheduleRead) {
    const request = read(s.location.cwd, null, null, null, "Schedules").finally(
      () => {
        if (s.scheduleRead === request) s.scheduleRead = null;
      },
    );
    s.scheduleRead = request;
  }
  return s.scheduleRead;
}

export function warmSchedules(s, cx) {
  const data = s.data,
    counts = data.scheduleCounts;
  if (!counts) return;
  if (!counts.total) {
    s.schedules = [];
    return;
  }
  if (
    s.schedules?.length === counts.total &&
    s.schedules.filter((r) => r.enabled).length === counts.enabled
  )
    return;
  const epoch = s.epoch;
  cx.spawn(async () => {
    try {
      const result = await fetchRows(s);
      if (epoch === s.epoch && sameBinding(result, data))
        s.schedules = result.schedules;
    } catch {
      // Speculative failures must not take the current page offline.
      // Opening Schedules retries and reports any error normally.
    }
  });
}

export async function schedulePage(s) {
  const base = s.data,
    result = await fetchRows(s);
  const rows = result.schedules;
  if (!Array.isArray(rows))
    throw Error("Unable to read schedules. Check the Factory CLI version.");
  if (result.projectId !== base.projectId || result.root !== base.root)
    return result;
  // Keep automatic refresh of the Inbox count and active runs while this
  // page stays open. A normal click needs only the lightweight read.
  const interval = base.runs.some(active) ? 2200 : 12000;
  const refresh =
    !sameBinding(result, base) ||
    Date.now() - Date.parse(base.refreshed) >= interval;
  const data = refresh
    ? await read(s.location.cwd, null, null, null, "Work")
    : base;
  if (!sameBinding(result, data))
    throw Error(
      "The checkout or active factory changed. Refreshing schedules…",
    );
  return {
    ...data,
    detail: null,
    schedules: rows,
    scheduleCounts: {
      total: rows.length,
      enabled: rows.filter((r) => r.enabled).length,
    },
  };
}
