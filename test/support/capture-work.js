// Private Desktop fixtures for the Work artboards. The separate delivery smoke
// test uses real snapshots and decisions. These frames never contact a worker.
export const prefix = "W",
  count = 21;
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
  if (i === 5)
    r.candidate.diff = r.candidate.diff.replaceAll(
      "save.js",
      "packages/reminders/src/persistence/save-retry.mjs",
    );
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
    } else {
      s.page = "Runs";
      v.showDismissed = true;
      const failed = { ...run, state: "failed", hasPatch: 0 };
      d.runs.push(
        { ...failed, runId: "retry-sends", title: "Retry failed sends" },
        {
          ...failed,
          runId: "calendar",
          title: "Sync calendar exports",
          dismissed: 1,
          worktreeKept: 0,
        },
      );
    }
  } else if ([2, 3, 13, 14, 17].includes(i)) {
    s.page = "New run";
    d.runs = [];
    v.newDraft("codex");
    const f = v.draft;
    f.task.set_value(task.task);
    f.acceptance.set_value(task.acceptance);
    if (i === 2) {
      f.task.set_value(
        "Prevent duplicate reminders when the client retries a save.\n\nA slow response can make the client send the same request twice. The server currently creates a second reminder even when the first save succeeded.\n\nReuse the original request ID on retries. Return the existing reminder when the same ID arrives again, even if the two requests arrive at the same time.\nAllow users to create two identical reminders with different request IDs.",
      );
      f.acceptance.set_value(
        "Send the same request twice and compare the returned IDs.\nRepeat with two simultaneous requests. Only one reminder should exist.\nSend the same text with a new request ID and verify a second reminder is created.",
      );
    }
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
  } else if (i >= 19) {
    s.page = "Schedules";
    const scheduled = {
      id: "weekly",
      spec: {
        automation: "weekly",
        label: "Weekly review",
        trigger: "friday",
        repositoryEnabled: true,
        revision: d.activeRevision,
        generation: 1,
        cron: "0 8 * * 5",
        task,
        taskType: "Automation",
      },
      next: [
        "2026-12-18T08:00:00.000Z",
        "2026-12-25T08:00:00.000Z",
        "2027-01-01T08:00:00.000Z",
      ],
      review: "review",
      recent: [],
    };
    const local = {
      id: "reminder-audit",
      spec: {
        ...daily,
        zone: "UTC",
        revision: d.activeRevision,
        generation: 1,
        adapter: "codex",
        task,
      },
      next,
      recent: [],
      convert: {
        review: "daily",
        path: "automations/reminder-audit/automation.md",
        content:
          '---\nenabled: true\ntriggers:\n  - provider: schedule\n    event: cron_fired\n    schedule: {cron: "0 9 * * *"}\nx-sheep-task: {"taskType":"Audit","seconds":90,"acceptance":"Check for duplicates."}\n---\n\nReview reminders for duplicates.',
      },
    };
    s.schedules = [
      scheduled,
      {
        ...scheduled,
        id: "copy",
        enabled: true,
        spec: {
          ...scheduled.spec,
          automation: "copy",
          label: "Copy check",
          cron: "0 8 * * *",
          trigger: "",
        },
        next,
        recent: [{ utc: "2026-12-17 08:00:00", status: "missed", detail: "" }],
      },
      local,
    ];
    s.scheduleReview =
      i === 20
        ? { id: "weekly", proof: "review" }
        : i === 21
          ? { id: local.id, proof: "daily" }
          : null;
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
      if (i === 4)
        r.reports = [
          {
            name: "brief",
            index: 1,
            beforeBuild: true,
            summary:
              "**Cause**: `save()` never checks the request ID.\n\n**Steps**\n\n- Look up the ID before writing.\n- Return the reminder that already exists.\n\nSee `src/reminders.mjs`.",
          },
        ];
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
