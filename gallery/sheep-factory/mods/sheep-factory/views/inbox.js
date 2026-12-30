import { factoryDestination } from "./factory-navigation.js";
import { eventList } from "./event-deliveries.js";
import { ready } from "./setup.js";
import { theme } from "herdr";
import { active, elapsed, label, parallelNote, queueLine } from "../model.js";
import { stack, row, text, note, button, badge, icon } from "./shared.js";

import { workList, record, runTime, status } from "./work-ui.js";
import { rule, title } from "./workflow-ui.js";
import { remoteRuns } from "./remote-runs.js";

function liveRow(v, r, action) {
  const t = theme(),
    line = row()
      .gap(10)
      .flex_nowrap()
      .child(icon("progress", t.accent, 17))
      .child(text(r.title, t.foreground, 14).font_medium().flex_1());
  if (!v.narrow) line.child(note(elapsed(r, v.state.data.refreshed)));
  line.child(action);
  const box = stack().p(16).gap(15).child(line);
  if (
    r.state !== "running" ||
    r.stage === "analysis" ||
    r.stage === "route" ||
    v.workspaceWidth < 560 ||
    v.narrow
  )
    return box.child(
      note(
        label(r.state) + "  ·  " + label(r.stage) + "  ·  Attempt " + r.attempt,
      ),
    );
  const meter = row().flex_nowrap().gap(7);
  const stages = ["Scope", "Build", "Checks", "Review", "Decision"];
  const current = ["scope", "build", "check", "review"].indexOf(
    r.stage === "regression" ? "check" : r.stage,
  );
  stages.forEach((stage, i) => {
    const color = i < current ? t.ansi2 : i === current ? t.accent : t.muted;
    if (i) meter.child(rule().flex_1());
    meter
      .child(
        i < current
          ? icon("check", color, 14)
          : text(i === current ? "◉" : "○", color, 14),
      )
      .child(text(stage, color, 12));
  });
  return box.child(meter);
}

function item(title, meta, action) {
  const t = theme();
  return row()
    .flex_none()
    .justify_between()
    .px(14)
    .py(11)
    .rounded(8)
    .bg(t.background)
    .border_1()
    .border_color(t.border)
    .child(
      stack()
        .flex_1()
        .gap(5)
        .child(text(title, t.foreground, 15).font_semibold())
        .child(meta),
    )
    .child(action);
}

function inboxItem(v, name, meta, action, symbol, color) {
  const t = theme(),
    line = row().min_h(82).px(15).py(14).gap(12).flex_none();
  const mark = row()
    .w(v.narrow ? 18 : 32)
    .h(v.narrow ? 18 : 32)
    .justify_center()
    .rounded(7)
    .bg(v.narrow ? t.surface : color.slice(0, 7) + "1c")
    .child(icon(symbol, color, 16));
  const label = text(name, t.foreground, 14).font_medium();
  if (v.narrow)
    return stack()
      .p(14)
      .child(row().flex_nowrap().child(mark).child(label.flex_1()))
      .child(row().pl(26).child(note(meta).flex_1()).child(action));
  return line
    .flex_nowrap()
    .child(mark)
    .child(stack().flex_1().gap(6).child(label).child(note(meta)))
    .child(action);
}
function group(items) {
  const t = theme();
  const box = stack().gap(0).rounded(9).border_1().border_color(t.border);
  items.forEach((item, i) => {
    if (i) box.child(stack().h(1).mx(14).bg(t.border));
    box.child(item);
  });
  return box;
}

function cancelQueued(v, r) {
  return button(
    "cancel-" + r.runId,
    "Cancel",
    (cx) =>
      v.submit(cx, {
        command: "cancel",
        runId: r.runId,
        expectedVersion: r.version,
      }),
    "",
    v.state.pending,
  );
}

function queuedRuns(v, body, runs) {
  const t = theme();
  body.child(
    row()
      .justify_between()
      .flex_none()
      .child(note("Queued  ·  " + runs.length))
      .child(
        button(
          "parallel-runs",
          row()
            .gap(6)
            .child(icon("gauge", t.accent, 14))
            .child(text("Change parallel runs", t.accent, 13)),
          (cx) => v.navigate(cx, "Machines"),
          "link",
        ).px(0),
      ),
  );
  body.child(
    workList(
      runs.map((r) =>
        record(
          v,
          r.title,
          [
            r.runId,
            "Queued " + runTime(r.started, v.state.data.refreshed),
            queueLine(r.queuePosition),
          ].join("  ·  "),
          badge("queued"),
          cancelQueued(v, r),
        ),
      ),
    ),
  );
}

function runRow(v, r) {
  const s = v.state;
  const time = runTime(r.updated, s.data.refreshed);
  const live = ["running", "canceling", "accepting"].includes(r.state);
  const title =
    r.state === "await_gate"
      ? "Answer question"
      : r.state === "await_owner"
        ? "Review patch"
        : live
          ? "View live"
          : active(r)
            ? "Inspect"
            : "Open";
  const action = button(
    "open-" + r.runId,
    title,
    (cx) => v.navigate(cx, s.page, r.runId),
    "",
    s.pending,
  );
  action.track_focus(v.rowFocus.get(r.runId));
  if (s.page === "Work") {
    const t = theme();
    if (live) return liveRow(v, r, action);
    if (r.state === "queued")
      return inboxItem(
        v,
        r.title,
        "Queued  ·  " + queueLine(r.queuePosition),
        action,
        "pause",
        t.muted,
      );
    if (!active(r)) {
      const record = row()
        .flex_1()
        .flex_nowrap()
        .child(text(r.title).flex_1().truncate())
        .child(badge(r.state));
      if (!v.narrow) record.child(note(time).w(78));
      return button(
        "open-" + r.runId,
        record.child(text("›", t.muted, 16)),
        (cx) => v.navigate(cx, s.page, r.runId),
        "link",
        s.pending,
      )
        .h(52)
        .px(0)
        .w_full()
        .track_focus(v.rowFocus.get(r.runId))
        .accessibility_label("Inspect " + r.title);
    }
    const ready = r.state === "await_owner";
    const subtitle = [
      r.question
        ? r.gateStage + "  ·  " + r.question
        : ready
          ? "Patch ready"
          : label(r.state),
      ready && r.fileCount
        ? r.fileCount + (r.fileCount === 1 ? " file" : " files") + " changed"
        : "Attempt " + r.attempt,
      time,
    ].join("  ·  ");
    return inboxItem(
      v,
      r.title,
      subtitle,
      action,
      ready ? "runs" : r.question ? "question" : "warning",
      ready ? t.ansi3 : r.question ? t.accent : t.blocked,
    );
  }
  const ended = ["failed", "canceled"].includes(r.state);
  const progress =
    ended && !r.hasPatch
      ? "No patch recorded"
      : ended || active(r)
        ? "Attempt " + r.attempt
        : "";
  const actions = [badge(r.state)];
  if (r.state === "discarded") actions.push(again(v, r));
  return record(
    v,
    r.title,
    [r.runId, time, progress].filter(Boolean).join("  ·  "),
    ...actions,
    action,
  );
}

function again(v, r) {
  return button(
    "again-" + r.runId,
    "Run again",
    (cx) => v.runAgain(cx, r),
    "",
    v.state.pending,
  );
}

function dismissedRuns(v, body, runs) {
  const s = v.state,
    t = theme();
  body.child(
    button(
      "toggle-dismissed",
      row()
        .gap(8)
        .child(icon(v.showDismissed ? "down" : "right", t.muted, 14))
        .child(note("Dismissed  ·  " + runs.length)),
      (cx) => {
        v.showDismissed = !v.showDismissed;
        cx.notify();
      },
      "link",
    )
      .px(0)
      .justify_start(),
  );
  if (!v.showDismissed) return;
  body.child(
    workList(
      runs.map((r) =>
        record(
          v,
          r.title,
          [
            r.runId,
            runTime(r.updated, s.data.refreshed),
            label(r.state) +
              (r.worktreeKept ? ", worktree kept" : ", worktree removed"),
          ].join("  ·  "),
          badge("dismissed"),
          again(v, r),
          button(
            "open-" + r.runId,
            "Open",
            (cx) => v.navigate(cx, s.page, r.runId),
            "",
            s.pending,
          ),
        ),
      ),
    ),
  );
}

export function listing(v, body, work) {
  const s = v.state,
    d = s.data;
  if (s.page === "Work" && remoteRuns(v, body)) return;
  if (s.page === "Runs") {
    eventList(v, body);
    const queued = d.runs
        .filter((r) => r.state === "queued")
        .sort((a, b) => (a.queuePosition ?? 0) - (b.queuePosition ?? 0)),
      shown = d.runs.filter((r) => !r.dismissed && r.state !== "queued"),
      hidden = d.runs.filter((r) => r.dismissed);
    if (!d.runs.length)
      body.child(note("Your first delivery will appear here."));
    else {
      if (queued.length) queuedRuns(v, body, queued);
      if (shown.length) body.child(workList(shown.map((r) => runRow(v, r))));
      if (hidden.length) dismissedRuns(v, body, hidden);
      const working = parallelNote(d.parallel);
      body.child(
        note(
          (queued.length && working
            ? working +
              " Queued runs start in order when a run stops working. Runs waiting for you don’t take a slot."
            : "Each run keeps its original factory revision and decisions.") +
            (hidden.length
              ? " Dismissed runs stay out of the list, not out of history."
              : ""),
        ),
      );
    }
    return;
  }
  if (
    !d.runs.length &&
    d.activeRevision &&
    work.count === 0 &&
    !d.scheduleCounts?.total
  )
    return ready(v, body);
  body
    .gap(0)
    .py(16)
    .px(v.narrow ? 16 : 24);
  body.child(
    row()
      .h(40)
      .flex_none()
      .gap(8)
      .child(text("Needs you", theme().foreground, 15).font_semibold())
      .child(note(work.count ?? "–")),
  );
  if (work.count === null)
    body.child(
      text(
        "Factory reviews unavailable. Retrying automatically.",
        theme().blocked,
      ),
    );
  else if (!work.count)
    body.child(
      note(
        d.runs.length
          ? "All caught up. No pending reviews or inspections."
          : d.activeRevision
            ? "Start your first delivery with New run. Reviews will appear here."
            : "Set up a factory to start your first delivery.",
      ),
    );
  const pending = work.decisions.map((r) => runRow(v, r));
  for (const change of work.changes) {
    const action = button(
      "review-" + change.comparison,
      "Review change",
      (cx) => v.openChange(cx, change),
      "",
      s.pending,
    );
    pending.push(
      inboxItem(
        v,
        change.title,
        (change.kind === "threshold" ? "Shadow threshold" : "Factory change") +
          "  ·  For future runs",
        action.track_focus(v.rowFocus.get(change.comparison)),
        "file",
        theme().accent,
      ),
    );
  }
  const setupText = {
    approve: "Needs approval",
    token: "Needs token",
    signin: "Needs sign-in",
    missing: "Not installed",
  };
  for (const n of work.setup ?? [])
    pending.push(
      inboxItem(
        v,
        n.server + " isn't set up on " + n.machine,
        "MCP server  ·  " + (setupText[n.state] ?? n.state),
        button(
          "mcp-setup-" + n.machine + "-" + n.server,
          "Set up",
          (cx) => {
            s.mcpServer = n.server;
            s.mcpAdd = null;
            factoryDestination(v, cx, "MCP servers");
          },
          "",
          s.pending,
        ),
        "plug",
        theme().ansi3,
      ),
    );
  if (pending.length) body.child(group(pending));
  if (work.running.length) {
    body.child(
      row()
        .mt(19)
        .h(40)
        .flex_none()
        .child(text("In progress", theme().foreground, 15).font_semibold())
        .child(note(work.running.length)),
    );
    body.child(group(work.running.map((r) => runRow(v, r))));
  }
  if (work.recent.length) {
    body.child(
      row()
        .justify_between()
        .mt(19)
        .h(40)
        .flex_none()
        .child(text("Recent runs", theme().foreground, 15).font_semibold())
        .child(
          button(
            "all-runs",
            "All runs  →",
            (cx) => v.navigate(cx, "Runs"),
            "link",
            s.pending,
          ).text_color(theme().accent),
        ),
    );
    for (const r of work.recent) body.child(rule()).child(runRow(v, r));
  }
  const counts = d.scheduleCounts;
  if (counts?.total)
    body.child(stack().h(15)).child(
      item(
        "Schedules",
        note(
          counts.enabled +
            " enabled  ·  " +
            (counts.total - counts.enabled) +
            " paused",
        ),
        button(
          "manage-schedules",
          "Manage",
          (cx) => v.navigate(cx, "Schedules"),
          "",
          s.pending,
        ),
      ),
    );
}

export function reconnecting(v, body, work) {
  const s = v.state,
    t = theme(),
    now = s.data.refreshed;
  body.child(
    row()
      .gap(8)
      .py(8)
      .child(icon("offline", t.ansi3, 16))
      .child(
        text(
          "Last updated at " +
            now.slice(11, 16) +
            " UTC. You can review patches once the connection returns.",
          t.ansi3,
        ).flex_1(),
      )
      .tooltip(s.error),
  );
  function group(name, count) {
    body.child(rule()).child(title(name + "  ·  " + (count ?? "–"), 18).mt(8));
  }
  group("Needs you", work.count);
  if (work.count === null)
    body.child(note("Some decisions may be missing from the last update."));
  if (!work.count && work.count !== null)
    body.child(note("No pending decisions at the last update."));
  for (const r of work.decisions) {
    const ready = r.state === "await_owner";
    const files = r.fileCount
      ? r.fileCount + (r.fileCount === 1 ? " file" : " files")
      : label(r.state);
    body.child(
      record(
        v,
        r.title,
        "Attempt " + r.attempt + "  ·  " + files,
        button(
          "offline-" + r.runId,
          r.question
            ? "Answer question"
            : ready
              ? "Review patch"
              : "Inspect run",
          () => {},
          "",
          true,
        ),
      ).mb(6),
    );
  }
  for (const change of work.changes)
    body.child(
      record(
        v,
        change.title,
        "For future runs",
        button(
          "offline-change-" + change.comparison,
          "Review change",
          () => {},
          "",
          true,
        ),
      ),
    );
  if (work.running.length) {
    group("In progress", work.running.length);
    for (const r of work.running)
      body.child(
        record(
          v,
          r.title,
          "Last recorded stage  ·  " + label(r.stage),
          status("Last known state", "neutral"),
        ).mb(6),
      );
  }
  if (work.recent.length) {
    group("Recent", work.recent.length);
    for (const r of work.recent)
      body.child(record(v, r.title, runTime(r.updated, now), badge(r.state)));
  }
  body
    .child(rule())
    .child(
      text(
        "The coordinator keeps working while this panel reconnects.",
        t.muted,
      ).mt(8),
    );
}
