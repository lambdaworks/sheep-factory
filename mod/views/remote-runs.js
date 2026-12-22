import { label } from "../model.js";
import {
  button,
  field,
  heading,
  note,
  path,
  row,
  section,
  stack,
  text,
} from "./shared.js";

function review(v, body) {
  const { entry, runId, run, stale } = v.state.remoteDetail;
  const pending = v.state.pending;
  body.child(
    row()
      .gap(8)
      .child(
        button(
          "remote-back",
          "Back to Work",
          (cx) => v.back(cx),
          "link",
          pending,
        ),
      )
      .child(
        button(
          "remote-detail-refresh",
          "Refresh",
          (cx) => v.remoteAction(cx, "detail", { runId }),
          "link",
          pending,
        ),
      ),
  );
  body.child(heading(entry.name + " · " + runId));
  if (!run)
    return body.child(
      note(
        pending
          ? "Loading remote run…"
          : "Open the remote run again to load its details.",
      ),
    );
  body.child(
    note(
      label(run.state) +
        " · Attempt " +
        run.attempt +
        " · " +
        entry.snapshot.machine,
    ),
  );
  body.child(text(run.task));
  body.child(note(run.acceptance));
  for (const event of run.policyEvents ?? [])
    body.child(
      note(
        "Attempt " +
          event.attempt +
          " · " +
          label(event.origin) +
          " hook " +
          event.order +
          " · " +
          event.worker +
          " · " +
          label(event.outcome),
      ),
    );
  if (run.branch) body.child(path(run.branch, v.narrow));
  for (const [title, content] of [
    ["Patch", run.diff],
    ["Regression", run.regression?.log],
    ["Checks", run.check?.log],
  ]) {
    if (content) body.child(section(title).child(path(content, v.narrow)));
  }
  for (const finding of run.review?.findings ?? [])
    body.child(note(JSON.stringify(finding)));
  const runRequest = { runId, expectedVersion: run.version };
  if (stale) body.child(note("Refresh the runner to verify current evidence."));
  const blocked = pending || stale;
  const controls = row().flex_wrap().gap(8);
  if (["running", "canceling", "inspection", "accepting"].includes(run.state)) {
    if (run.state === "running")
      controls.child(
        button(
          "remote-cancel",
          "Cancel run",
          (cx) => v.remoteAction(cx, "cancel", runRequest),
          "",
          blocked,
        ),
      );
    controls.child(
      button(
        "remote-resume",
        "Reconcile",
        (cx) => v.remoteAction(cx, "resume", runRequest),
        "",
        blocked,
      ),
    );
  }
  if (run.gate && ["await_owner", "exhausted"].includes(run.state)) {
    const decision = (cx, disposition) => {
      const reason = v.rejection.value().trim();
      if (disposition === "accept" || reason)
        v.remoteAction(cx, "decide", {
          ...runRequest,
          ...run.gate,
          disposition,
          reason,
        });
    };
    body.child(
      field("Reason for rework or discard", v.rejection, true, 68, {}),
    );
    if (run.state === "await_owner") {
      controls.child(
        button(
          "remote-accept",
          "Accept on " + entry.name,
          (cx) => decision(cx, "accept"),
          "primary",
          blocked || !run.canAccept,
        ),
      );
      controls.child(
        button(
          "remote-rework",
          "Request rework",
          (cx) => decision(cx, "rework"),
          "",
          blocked,
        ),
      );
    }
    controls.child(
      button(
        "remote-discard",
        "Discard",
        (cx) => decision(cx, "discard"),
        "",
        blocked,
      ),
    );
  }
  return body.child(controls);
}

function queuedRun(v, queued) {
  const s = v.state;
  const requestId = queued.requestId;
  const summary = row()
    .gap(8)
    .child(
      note(
        [
          queued.runId,
          queued.assignment?.name ?? queued.choice,
          queued.abandoned
            ? "Retries stopped"
            : label(queued.state ?? "queued"),
          queued.abandoned ? null : queued.issue,
        ]
          .filter(Boolean)
          .join(" · "),
      ),
    );
  if (queued.canCancel)
    summary.child(
      button(
        "cancel-queue-" + requestId,
        "Cancel queued run",
        (cx) =>
          v.submit(cx, {
            command: "remoteCancelQueued",
            queuedRequestId: requestId,
          }),
        "link",
        s.pending,
      ),
    );
  if (!queued.canAbandon) return summary;
  if (s.confirmAbandon !== requestId)
    return summary.child(
      button(
        "stop-retries-" + requestId,
        "Stop retrying",
        (cx) => {
          s.confirmAbandon = requestId;
          cx.notify();
        },
        "link",
        s.pending,
      ),
    );
  return stack()
    .child(summary)
    .child(
      note(
        "A delivery may still be running on " + queued.assignment.name + ".",
      ),
    )
    .child(
      row()
        .gap(8)
        .child(
          button(
            "keep-retrying-" + requestId,
            "Keep retrying",
            (cx) => {
              s.confirmAbandon = null;
              cx.notify();
            },
            "link",
            s.pending,
          ),
        )
        .child(
          button(
            "confirm-stop-retries-" + requestId,
            "Stop retries",
            (cx) =>
              v.submit(cx, {
                command: "remoteAbandonQueued",
                queuedRequestId: requestId,
              }),
            "primary",
            s.pending,
          ),
        ),
    );
}

export function remoteRuns(v, body) {
  const s = v.state;
  if (s.remoteDetail) {
    review(v, body);
    return true;
  }
  const runners = (s.data.remoteRunners ?? []).filter((r) =>
    r.snapshot.capabilities.includes("start"),
  );
  if (!runners.length && !s.data.remoteQueue?.length) return false;
  const box = section("Remote runs").child(
    button(
      "refresh-runners",
      "Refresh runners",
      (cx) => v.submit(cx, { command: "remoteRefresh" }),
      "link",
      s.pending || s.remotePoll,
    ),
  );
  const results = new Map(
    (s.remoteQueueResult ?? []).map((r) => [r.requestId, r]),
  );
  for (const item of s.data.remoteQueue ?? []) {
    const queued =
      item.receipt || item.abandoned
        ? item
        : (results.get(item.requestId) ?? item);
    if (!queued.receipt) box.child(queuedRun(v, queued));
  }
  for (const entry of runners) {
    const offline = s.remoteOffline?.includes(entry.name);
    box.child(
      text(
        entry.name +
          (offline ? " · Offline" : " · Last checked " + entry.snapshot.at),
      ),
    );
    for (const run of entry.snapshot.runs) {
      const summary = run.runId + " · " + label(run.state);
      box.child(
        entry.snapshot.capabilities.includes("detail")
          ? button(
              "remote-" + entry.name + "-" + run.runId,
              summary,
              (cx) => v.remoteRun(cx, entry, run.runId),
              "link",
              s.pending || offline,
            )
          : note(summary),
      );
    }
  }
  body.child(box);
  return false;
}
