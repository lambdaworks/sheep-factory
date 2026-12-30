import { sourcePicker } from "./entry.js";
import { theme } from "herdr";
import {
  row,
  stack,
  text,
  note,
  button,
  short,
  icon,
  notice,
} from "./shared.js";
import { title, rule } from "./workflow-ui.js";
import { fact, status, utcDate } from "./work-ui.js";

const time = (iso) => utcDate(iso) + "  ·  " + iso.slice(11, 16) + " UTC";
const name = (spec) =>
  spec.label + (spec.trigger ? "  /  " + spec.trigger : "");
const card = () =>
  stack()
    .p(16)
    .gap(11)
    .border_1()
    .border_color(theme().border)
    .rounded(9)
    .bg(theme().background);
function send(v, cx, schedule, operation, proof = null) {
  const {
    id: key,
    spec: { revision, generation },
  } = schedule;
  v.submit(cx, {
    command: "schedule",
    key,
    operation,
    spec: proof,
    revision,
    generation,
  });
}
function review(v, schedule) {
  return (cx) => {
    v.state.scheduleReview = {
      id: schedule.id,
      proof: schedule.review ?? schedule.convert.review,
    };
    cx.notify();
  };
}
export function conversionAction(v, schedule, locked) {
  if (schedule.convert.reason) return note(schedule.convert.reason);
  return row().child(
    button(
      "convert-" + schedule.id,
      "Preview conversion",
      review(v, schedule),
      "",
      locked,
    ),
  );
}
export function recentRuns(v, group, schedule) {
  for (const event of schedule.recent) {
    const line = row().child(
      note(event.utc + " UTC · " + event.status + " " + event.detail).flex_1(),
    );
    if (event.runId && event.status === "submitted")
      line.child(
        button("scheduled-" + event.runId, "Open run", (cx) =>
          v.navigate(cx, "Schedules", event.runId),
        ),
      );
    group.child(line);
  }
}
export function automationCard(v, schedule, locked) {
  const { spec, enabled, issue, stale, next, id } = schedule;
  const open = v.state.scheduleTimes === id;
  const state = enabled
    ? "Authorized"
    : stale
      ? "Review again"
      : "Not authorized";
  const header = row()
    .gap(10)
    .child(icon("calendar", theme().accent, 17))
    .child(title(name(spec), 15).flex_1())
    .child(status(state, enabled ? "done" : stale ? "waiting" : "neutral"));
  const group = card()
    .child(header)
    .child(
      note(
        (spec.repositoryEnabled ? "Enabled" : "Disabled") +
          " in repository  ·  " +
          spec.cron +
          " UTC",
      ),
    );
  if (issue) group.child(text(issue, theme().ansi3));
  else if (next.length) {
    group.child(
      fact(
        v,
        enabled ? "Next scheduled run" : "Next if authorized",
        time(next[0]),
      ),
    );
    if (open)
      for (const iso of next.slice(1, 3))
        group.child(fact(v, "Then", time(iso)));
    const actions = row()
      .justify_between()
      .child(
        button(
          "times-" + id,
          open ? "Hide upcoming times" : "More upcoming times",
          (cx) => {
            v.state.scheduleTimes = open ? null : id;
            cx.notify();
          },
          "link",
        )
          .px(0)
          .bg(theme().background)
          .text_color(theme().accent),
      );
    actions.child(
      enabled
        ? button(
            "pause-" + id,
            "Pause and clear pending",
            (cx) => send(v, cx, schedule, "pause"),
            "",
            locked,
          )
        : button(
            "review-" + id,
            "Review access",
            review(v, schedule),
            "",
            locked,
          ),
    );
    group.child(actions);
  }
  if (schedule.recent.length) {
    group.child(rule());
    recentRuns(v, group, schedule);
  }
  return group;
}

export function scheduleReview(v, body, locked) {
  const s = v.state,
    { id, proof } = s.scheduleReview;
  const schedule = s.schedules.find((r) => r.id === id);
  const back = (cx) => {
    s.scheduleReview = null;
    cx.notify();
  };
  body.child(
    row().child(
      button("back-schedules", "←  All schedules", back, "link").px(0),
    ),
  );
  if (
    !schedule ||
    !proof ||
    proof !== (schedule.review ?? schedule.convert?.review) ||
    schedule.issue ||
    schedule.spec.generation !== s.data.generation ||
    schedule.spec.revision !== s.data.activeRevision
  )
    return body.child(
      notice(
        "The schedule changed. Return to the list to review it again.",
        "warning",
      ),
    );
  const { spec, convert, next } = schedule;
  const summary = card();
  if (convert) {
    body
      .child(title("Convert daily schedule", 19))
      .child(
        note(
          "Only the private draft changes now. Saving the file will share these task details with the repository.",
        ),
      );
    summary
      .child(text(convert.path).font_family("Menlo"))
      .child(rule())
      .child(text(convert.content).font_family("Menlo"));
    body
      .child(summary)
      .child(
        note(
          "The local schedule stays unchanged until activation. Then authorize the new schedule separately on this Mac.",
        ),
      );
  } else {
    body.child(title("Authorize on this Mac", 19));
    summary
      .child(title(name(spec), 15))
      .child(note("automations/" + spec.automation + "/automation.md"))
      .child(rule())
      .child(
        fact(
          v,
          "Factory",
          short(spec.revision) + "  ·  generation " + spec.generation,
        ),
      )
      .child(
        fact(
          v,
          "Run target",
          (spec.target?.stage ?? spec.target?.worker ?? "Foreman") +
            "  ·  Workers  ·  " +
            spec.task.seconds +
            "s per stage",
        ),
      )
      .child(fact(v, "Schedule", spec.cron + " UTC"))
      .child(fact(v, "Next three runs", next.slice(0, 3).map(time).join("\n")))
      .child(rule())
      .child(title("Run prompt", 14))
      .child(text(spec.task.task))
      .child(fact(v, "Acceptance", spec.task.acceptance))
      .child(fact(v, "Task type", spec.taskType));
    if (spec.target)
      summary.child(note("Read-only report. No patch can be approved."));
    if (spec.target?.stage) summary.child(sourcePicker(v, s.scheduleReview));
    if (spec.task.bugId) summary.child(fact(v, "Bug ID", spec.task.bugId));
    body
      .child(summary)
      .child(
        note(
          "Runs use the latest commit and can incur recurring model charges. Automatic dispatch requires the local launch agent.",
        ),
      );
  }
  body.child(
    row()
      .justify_end()
      .child(button("cancel-schedule", "Cancel", back, "link"))
      .child(
        button(
          "confirm-schedule",
          convert ? "Create private draft" : "Authorize on this Mac",
          (cx) =>
            send(
              v,
              cx,
              schedule,
              convert ? "convert" : "authorize",
              spec.target?.stage
                ? { review: proof, sourceRun: s.scheduleReview.sourceRun }
                : proof,
            ),
          "primary",
          locked || !!(spec.target?.stage && !s.scheduleReview.sourceRun),
        ),
      ),
  );
}
