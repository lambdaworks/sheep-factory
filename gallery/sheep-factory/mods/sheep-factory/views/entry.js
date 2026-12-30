import { selector } from "./selector.js";
import { note, notice, section, text } from "./shared.js";
import { fact } from "./work-ui.js";

export function sourcePicker(v, state) {
  const runs = (v.state.data.runs ?? []).filter((r) => r.state === "accepted");
  if (!runs.length)
    return notice(
      "This stage needs an accepted patch and its check results from this checkout. No accepted run is available.",
      "warning",
    );
  return selector(
    v,
    "entry-source",
    state.sourceRun ?? "Select an accepted run",
    "runs",
    runs.map((r, i) => ({
      id: "entry-source-" + i,
      label: r.runId,
      detail: r.title,
      selected: r.runId === state.sourceRun,
      pick: (cx) => {
        state.sourceRun = r.runId;
        cx.notify();
      },
    })),
    { field: true, search: "Find an accepted run" },
  );
}
function targets(f, options) {
  const rows = [
    { label: "Foreman · Default", detail: "Start the full workflow" },
    ...options.workers.map((w) => ({
      ...w,
      label: "Worker · " + w.name,
      detail: "Read-only report",
      target: { worker: w.name },
    })),
    ...options.stages.map((s) => ({
      ...s,
      label: "Stage · " + s.name,
      detail: s.worker + (s.offPath ? "  ·  Off path" : ""),
      target: { stage: s.name },
    })),
  ];
  const current = rows.find(
    (r) =>
      r.target?.worker === f.target?.worker &&
      r.target?.stage === f.target?.stage,
  );
  return { rows, current };
}
export function startingPoint(v, options) {
  const f = v.draft;
  const { rows, current } = targets(f, options);
  return selector(
    v,
    "entry-target",
    current?.label ?? "Target unavailable",
    "branch",
    rows.map((r, i) => ({
      id: "entry-target-" + i,
      label: r.label,
      meta: r.issue || r.detail,
      disabled: !!r.issue,
      selected: r === current,
      pick: (cx) => {
        if (!r.issue) {
          f.target = r.target && { ...r.target };
          v.state.notice = "";
          cx.notify();
        }
      },
    })),
    { field: true, search: "Find a worker or stage" },
  );
}
export function targetDetails(v, body, options) {
  const f = v.draft;
  const { current } = targets(f, options);
  if (!current || current.issue)
    return body.child(
      notice(
        current?.issue ?? "The active factory no longer has this target.",
        "warning",
      ),
    );
  if (!f.target) return;
  const box = section("READ-ONLY REPORT");
  if (f.target.stage)
    box
      .child(text(current.prompt))
      .child(
        note(
          current.outputs ?? "Summarize the selected patch and check results.",
        ),
      )
      .child(sourcePicker(v, f.target));
  else box.child(note("The worker receives the task and eligible file names."));
  body.child(box.child(note("This run cannot edit files or accept a patch.")));
}
export function directPreview(v, body, preview) {
  const { entry, input } = preview;
  const details = section("REVIEW START").child(
    fact(v, "Worker", entry.worker),
  );
  if (entry.stage)
    details
      .child(fact(v, "Stage", entry.stage))
      .child(fact(v, "Source run", entry.sourceRun))
      .child(fact(v, "Evidence", entry.digest.slice(0, 12)));
  body
    .child(
      details
        .child(fact(v, "Task", input.task.task))
        .child(fact(v, "Acceptance", input.task.acceptance))
        .child(fact(v, "Factory", input.revision.slice(0, 12))),
    )
    .child(
      notice(
        "Read-only report on this Mac. No files will change. The report cannot approve a patch.",
      ),
    );
}
