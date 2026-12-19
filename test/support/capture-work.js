// Private Desktop fixtures for the Work artboards. The separate delivery smoke
// test uses real snapshots and decisions. These frames never contact a worker.
export const prefix = "W",
  count = 18;
import data from "./data.js";

export function frame(v, cx, i) {
  const s = v.state,
    d = JSON.parse(JSON.stringify(data)),
    r = d.detail;
  const task = {
    task: "Prevent duplicate reminders on retry",
    acceptance: "Two saves with the same request ID create one reminder.",
    seconds: 90,
  };
  const daily = {
    key: "reminder-audit",
    zone: "Europe/Belgrade",
    time: "09:00",
  };
  const next = [18, 19, 20].map((day) => "2026-12-" + day + "T08:00:00.000Z");
  Object.assign(s, {
    page: "Work",
    data: d,
    online: true,
    selected: null,
    preview: null,
  });
  Object.assign(d, {
    codex: i !== 17,
    generation: 1,
    root: "/tmp/reminders",
    changes: [],
    scheduleCounts: null,
  });
  Object.assign(r, {
    task,
    summary:
      "Skip writes when a reminder with the same request ID already exists.",
    adapter: "codex",
    scope: { behavior: "Identify the duplicate write." },
  });
  d.refreshed = "2026-12-18T09:42:00Z";
  Object.assign(d.runs[0], {
    title: task.task,
    fileCount: 2,
    started: "2026-12-18T09:39:46Z",
    updated: d.refreshed,
  });
  r.events = [
    "scope_completed",
    "build_completed",
    "check_completed",
    "review_completed",
  ].map((event, index) => ({
    event,
    attempt: 1,
    version: index + 1,
    occurred: "2026-12-18T09:" + String(39 + index) + ":00Z",
  }));
  r.check.argv = ["node", "--test"];
  r.candidate.diff +=
    "\ndiff --git a/retry.test.js b/retry.test.js\n--- /dev/null\n+++ b/retry.test.js\n@@ -0,0 +1 @@\n+test('retry', retry)";
  if (i === 4 || i === 12) r.events = r.events.slice(0, 1);
  if (i === 1 || i === 10) {
    const run = d.runs[0];
    for (const [runId, state, title] of [
      ["offset", "accepted", "Normalize timezone offsets"],
      ["copy", "discarded", "Update notification copy"],
      ["archive", "accepted", "Skip archived reminders"],
    ])
      d.runs.push({ ...run, runId, state, title });
    if (i === 1) {
      d.changes = [data.changes[0]];
      d.runs.push({
        ...run,
        runId: "time",
        state: "running",
        stage: "build",
        title: "Handle daylight saving time",
      });
    } else s.page = "Runs";
  } else if ([2, 3, 13, 14, 17].includes(i)) {
    s.page = "New run";
    d.runs = [];
    v.newDraft("codex");
    const f = v.draft;
    f.task.set_value(task.task);
    f.acceptance.set_value(task.acceptance);
    f.advanced = i === 3;
    f.daily = i === 13 || i === 14;
    f.zone.set_value(daily.zone);
    f.scheduleName.set_value(daily.key);
    if (i === 14)
      s.preview = {
        input: { daily, task, adapter: "codex", generation: 1 },
        next,
        base: d.base,
        revision: d.activeRevision,
      };
  } else if (i === 15) {
    s.page = "Schedules";
    s.schedules = [false, true].map((enabled) => ({
      id: enabled ? "copy-check" : daily.key,
      enabled,
      recent: [],
      next,
      spec: {
        ...daily,
        task: enabled ? { ...task, task: "Check notification copy" } : task,
        revision: d.activeRevision,
        generation: 1,
        adapter: "codex",
      },
    }));
  } else if (i === 16) d.runs = [];
  else {
    s.selected = r.runId;
    if (i === 4 || i === 12) {
      Object.assign(r, {
        state: i === 4 ? "running" : "inspection",
        stage: "build",
        gate: null,
        candidate: null,
        review: null,
        check: null,
        regression: null,
        summary: "",
      });
      if (i === 12)
        r.reason = "The worker disconnected before reporting a result.";
      d.runs[0].managed = true;
    }
    if (i === 7) {
      r.check = {
        argv: ["node", "--test"],
        exit: 1,
        log: "✕ replay after reconnect\n  Expected 1 reminder, received 2\n  test/reminders.test.js:42",
      };
      r.canAccept = false;
    }
    if (i === 9) {
      Object.assign(r, {
        state: "accepted",
        attempt: 2,
        branch: "herdr/retry",
        quality: {
          corrections: [],
          gates: [
            {
              attempt: 1,
              action: "rework",
              gateId: "earlier",
              reason: "Test offline replay",
            },
            { attempt: 2, action: "accept", gateId: "review" },
          ],
        },
      });
    }
    Object.assign(d.runs[0], { state: r.state, stage: r.stage });
    v.updateRun(r);
    if (i === 6 || i === 7) v.run.tab = "checks";
    if (i === 11) v.run.tab = "timeline";
    if (i === 8 || i === 18) {
      v.beginDecision(cx, r, i === 8 ? "rework" : "discard");
      if (!v.run.action) throw Error("Decision form unavailable");
      v.reasonKind = i === 8 ? "defect" : "other";
      v.reason.set_value(
        i === 8 ? "Test offline replay." : "The task is no longer needed.",
      );
    }
  }
  v.prepareRows(cx);
  cx.notify();
}
