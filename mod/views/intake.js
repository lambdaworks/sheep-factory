import { modelSummary } from "./model-picker.js";
import { planIssues } from "./model-checks.js";
import { theme } from "herdr";
import { active, draftIssue, intakeAction, launchInput } from "../model.js";
import {
  button,
  controls,
  field,
  heading,
  note,
  path,
  row,
  section,
  short,
  text,
} from "./shared.js";

function toggle(v, cx, key, value) {
  v.draft[key] = value;
  v.state.notice = "";
  cx.notify();
}

function review(v, body) {
  const { preview: p } = v.state;
  const { task, daily } = p.input;
  const card = section("DAILY SCHEDULE   /   STARTS PAUSED")
    .child(heading(task.task))
    .child(text(task.acceptance))
    .child(
      note(
        task.seconds +
          " seconds per stage  ·  " +
          v.state.data.graph.settings.maxAttempts +
          " attempts" +
          (task.bugId ? "  ·  " + task.bugId : ""),
      ),
    )
    .child(text(daily.key + "  ·  " + daily.time + " " + daily.zone))
    .child(note("Next times if enabled (UTC)"))
    .child(path(p.next.join("\n"), v.narrow))
    .child(
      note(
        "Each run uses the latest commit. Enable separately in Work → Schedules. Automatic dispatch requires the local launch agent.",
      ),
    );
  body.child(card);
  launchSettings(v, body, p.base, p.revision);
}

function launchSettings(v, body, base, revision) {
  const d = v.state.data,
    plan = d.graph;
  const settings = section("LAUNCH SETTINGS")
    .child(path(d.root, v.narrow))
    .child(path("Base " + base, v.narrow))
    .child(
      note(
        "Revision " +
          short(revision) +
          "  ·  " +
          plan.stages.map((st) => st.worker).join(" → "),
      ),
    )
    .child(text(plan.settings.checks.map((c) => c.argv.join(" ")).join(", ")));
  if (v.draft.adapter === "codex") {
    modelSummary(v, settings, plan);
    settings.child(
      note(
        "Codex  ·  " +
          [...new Set(plan.stages.map((st) => st.model).filter(Boolean))].join(
            ", ",
          ),
      ),
    );
  }
  body.child(settings);
}

export function intake(v, body) {
  const s = v.state,
    d = s.data,
    b = d.graph,
    f = v.draft;
  if (!b || b.revision !== d.activeRevision || !b.ready || !f) {
    body
      .child(text(d.diagnostic || "Review the active factory before starting."))
      .child(
        button(
          "review-blueprint",
          "Open blueprint",
          (cx) => v.navigate(cx, "Blueprint"),
          "",
          s.pending,
        ),
      );
    return;
  }
  if (s.preview) return review(v, body);
  if (s.checkingInput) {
    body.child(heading("Checking schedule…"));
    return;
  }
  const demo = f.adapter === "demo";
  const options = row().justify_between();
  const mode = row();
  if (d.demo || demo)
    for (const [key, title] of [
      ["demo", "Reminders demo"],
      ["codex", "Codex"],
    ]) {
      mode.child(
        button(
          "mode-" + key,
          title,
          (cx) => toggle(v, cx, "adapter", key),
          f.adapter === key ? "selected" : "link",
          s.pending || (key === "demo" && !d.demo),
        ),
      );
    }
  else
    mode.child(
      note(
        "Codex  ·  " +
          b.settings.maxAttempts +
          " attempts  ·  Local branch only",
      ),
    );
  options.child(mode).child(
    row()
      .child(
        button(
          "once",
          "Run once",
          (cx) => toggle(v, cx, "daily", false),
          !f.daily ? "selected" : "link",
          s.pending,
        ),
      )
      .child(
        button(
          "daily",
          "Daily schedule",
          (cx) => toggle(v, cx, "daily", true),
          f.daily ? "selected" : "link",
          s.pending,
        ),
      ),
  );
  body.child(options);
  const busy = d.runs.find(active);
  if (busy && !f.daily)
    body.child(
      row()
        .child(
          text(
            "Finish the current delivery first. Your draft stays here.",
            theme().blocked,
          ),
        )
        .child(
          button(
            "busy-run",
            "Open run",
            (cx) => v.navigate(cx, "Runs", busy.runId),
            "",
            s.pending,
          ),
        ),
    );
  if (d.dirty)
    body.child(
      note(
        "Only committed files enter a delivery. Local edits stay in this checkout.",
      ),
    );
  if (demo && d.demo) {
    body.child(
      section("DETERMINISTIC DEMO")
        .child(text(d.demo.task))
        .child(note(d.demo.acceptance))
        .child(note("No model requests  ·  30 seconds per stage")),
    );
  } else {
    if (s.catalog?.source === "bundled")
      for (const issue of planIssues(s.catalog, b))
        body.child(text(issue, theme().blocked, 12));
    if (!d.codex && !f.daily)
      body.child(
        text(
          "Codex was not found. Install the standalone CLI or set HERDR_FACTORY_CODEX to its absolute path in Desktop.",
          theme().blocked,
        ),
      );
    body
      .child(field("What should change?", f.task, true))
      .child(field("How will we know it works?", f.acceptance, true));
    body.child(
      note(
        f.daily
          ? "When enabled, each run sends the task, project file names, selected file contents and review evidence to Codex. Charges may apply."
          : "Codex receives your task, project file names, selected file contents and review evidence. Charges may apply.",
      ),
    );
    body.child(
      row()
        .child(
          button(
            "advanced",
            f.advanced ? "Hide advanced settings" : "Advanced settings",
            (cx) => toggle(v, cx, "advanced", !f.advanced),
            "",
            s.pending,
          ),
        )
        .child(
          note(f.type.value() + "  ·  " + f.seconds.value() + "s per stage"),
        ),
    );
    if (f.advanced) {
      body.child(
        section("ADVANCED SETTINGS")
          .child(field("Task type", f.type))
          .child(
            field("Bug ID · Optional, reuse for related variants", f.bugId),
          )
          .child(field("Seconds per stage · 1–300", f.seconds)),
      );
      launchSettings(v, body, d.base, d.activeRevision);
    }
  }
  if (f.daily)
    body.child(
      section("SAVE PAUSED")
        .child(field("Schedule ID", f.scheduleName))
        .child(field("Daily time · HH:MM", f.time))
        .child(field("Time zone · e.g. Europe/Belgrade", f.zone))
        .child(
          note(
            "Review the next three times before saving. Enable separately in Work → Schedules.",
          ),
        ),
    );
}

export function intakeActions(v) {
  const s = v.state,
    d = s.data,
    f = v.draft;
  const issue = draftIssue(launchInput(f, d));
  const busy = !f.daily && d.runs.some(active);
  const blocked =
    !controls(v) ||
    s.loading ||
    !d.graph?.ready ||
    d.graph?.revision !== d.activeRevision ||
    busy ||
    !!issue;
  const hint = f.daily
    ? s.preview
      ? "Starts paused"
      : "Preview upcoming times."
    : "Review the patch before accepting it.";
  const message = busy ? "Project busy" : issue || hint;
  return row()
    .justify_between()
    .flex_none()
    .px(15)
    .py(10)
    .bg(theme().chrome)
    .child(note(message).flex_1())
    .child(
      button(
        f.daily && !s.preview ? "review-schedule" : "launch",
        intakeAction(f, s),
        (cx) => v.launch(cx),
        "primary",
        blocked,
      ),
    );
}
