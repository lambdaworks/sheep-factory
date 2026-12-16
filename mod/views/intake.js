import { modelSummary } from "./model-picker.js";
import { planIssues } from "./model-checks.js";
import { theme } from "herdr";
import {
  active,
  automatic,
  draftIssue,
  fileList,
  isTest,
  launchInput,
  suggestedTest,
} from "../model.js";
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
  const { data: d, preview: p } = v.state;
  const { task, taskType, adapter, daily } = p.input;
  const plan = d.graph;
  const card = section(
    daily
      ? "DAILY SCHEDULE   /   STARTS PAUSED"
      : "DELIVERY   /   " + taskType.toUpperCase(),
  )
    .child(heading(task.task))
    .child(text(task.acceptance))
    .child(
      note(
        task.seconds +
          " seconds per stage  ·  " +
          plan.settings.maxAttempts +
          " attempts" +
          (task.bugId ? "  ·  " + task.bugId : ""),
      ),
    )
    .child(
      text(
        p.reason ? "Proposed file permissions" : "Allowed files",
      ).font_semibold(),
    );
  if (p.reason) card.child(note(p.reason));
  for (const file of p.files)
    card.child(
      path((p.added?.includes(file) ? "New · " : "") + file, v.narrow),
    );
  if (p.reason)
    card.child(
      row()
        .child(button("edit-files", "Edit files", (cx) => v.back(cx)))
        .child(
          note(
            daily
              ? "Every occurrence uses this exact list."
              : "Starting the run approves only these paths.",
          ),
        ),
    );
  body.child(card);
  const settings = section("LAUNCH SETTINGS")
    .child(path(d.root, v.narrow))
    .child(path("Base " + p.base, v.narrow))
    .child(
      note(
        "Revision " +
          short(p.revision) +
          "  ·  " +
          plan.stages.map((st) => st.worker).join(" → "),
      ),
    )
    .child(text(plan.settings.checks.map((c) => c.argv.join(" ")).join(", ")));
  if (adapter === "codex") {
    modelSummary(v, settings, plan, p.auth);
    settings
      .child(
        note(
          "Codex  ·  " +
            [
              ...new Set(plan.stages.map((st) => st.model).filter(Boolean)),
            ].join(", "),
        ),
      )
      .child(
        text(
          "Codex receives the task, approved file contents and review evidence. Model usage can incur charges.",
        ),
      );
  }
  if (daily) {
    settings
      .child(text(daily.key + "  ·  " + daily.time + " " + daily.zone))
      .child(note("Next times if enabled (UTC)"))
      .child(path(p.next.join("\n"), v.narrow))
      .child(
        note(
          "Each occurrence uses the latest commit. Enable separately in Work → Schedules. Automatic dispatch requires the local launch agent.",
        ),
      );
  } else {
    settings.child(
      text(
        "Core and isolation checked  ·  " +
          (p.auth === "demo"
            ? "Demo workers · No model calls"
            : p.auth === "api-key"
              ? "Core API key"
              : "Factory sign-in"),
        theme().done,
      ),
    );
  }
  body.child(settings);
}

function files(v, body) {
  const s = v.state,
    f = v.draft;
  const list = fileList(f.files.value()),
    suggestion = suggestedTest(list);
  const actions = row().child(
    button(
      "pick-writes",
      "Choose files…",
      (cx) => v.pickWrites(cx),
      "",
      s.pending,
    ),
  );
  if (!list.some(isTest))
    actions.child(
      button(
        "add-test",
        "Add regression test",
        (cx) => {
          f.files.set_value([...list, suggestion].join(", "));
          s.notice = "";
          cx.notify();
        },
        "",
        s.pending,
      ),
    );
  body
    .child(field("Files this run may edit", f.files, true))
    .child(actions)
    .child(
      note(
        "Use exact paths separated by commas or new lines. Include a new test such as " +
          suggestion +
          ".",
      ),
    );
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
    body
      .child(
        heading(
          automatic(f) ? "Codex is proposing files…" : "Checking your draft…",
        ),
      )
      .child(note("No delivery or schedule has been created."));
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
        .child(path(d.demo.files.join(", "), v.narrow))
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
        automatic(f)
          ? "Automatic · Suggest files sends the task, acceptance criteria and up to 300 committed file names to Codex. Charges may apply. Review the list before starting."
          : "Restricted · Only the files you choose in Advanced settings can change.",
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
      const permissions = section("FILE PERMISSIONS").child(
        row()
          .child(
            button(
              "automatic-files",
              "Automatic",
              (cx) => toggle(v, cx, "restricted", false),
              !f.restricted ? "primary" : "",
              s.pending,
            ),
          )
          .child(
            button(
              "restricted-files",
              "Restricted",
              (cx) => toggle(v, cx, "restricted", true),
              f.restricted ? "primary" : "",
              s.pending,
            ),
          ),
      );
      if (f.restricted) files(v, permissions);
      else
        permissions.child(
          note(
            "Codex proposes an implementation scope and a new regression test. Choose Restricted to select files yourself.",
          ),
        );
      body.child(permissions);
      body.child(
        section("ADVANCED SETTINGS")
          .child(field("Task type", f.type))
          .child(
            field("Bug ID · Optional, reuse for related variants", f.bugId),
          )
          .child(field("Seconds per stage · 1–300", f.seconds)),
      );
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
  const suggest = automatic(f);
  const issue = draftIssue(launchInput(f, d), suggest);
  const busy = !f.daily && d.runs.some(active);
  const blocked =
    !controls(v) ||
    s.loading ||
    !d.graph?.ready ||
    d.graph?.revision !== d.activeRevision ||
    busy ||
    !!issue;
  const message = busy
    ? "Project busy"
    : issue ||
      (s.preview
        ? f.daily
          ? "Starts paused"
          : "Local branch only"
        : suggest
          ? "Review files before approval"
          : f.daily
            ? "Preview upcoming times"
            : "Review checks before launch");
  const title = s.checkingInput
    ? suggest
      ? "Proposing…"
      : "Checking…"
    : s.preview
      ? f.daily
        ? "Save paused schedule"
        : "Start delivery"
      : suggest
        ? "Suggest files"
        : f.daily
          ? "Review schedule"
          : "Review run";
  return row()
    .justify_between()
    .flex_none()
    .px(15)
    .py(10)
    .bg(theme().chrome)
    .child(note(message).flex_1())
    .child(
      button(
        s.preview ? "launch" : "review-run",
        title,
        (cx) => (s.preview ? v.launch(cx) : v.reviewRun(cx)),
        "primary",
        blocked,
      ),
    );
}
