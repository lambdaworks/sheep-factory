import { startingPoint, directPreview } from "./entry.js";
import { modelSummary } from "./model-picker.js";
import { planIssues } from "./model-checks.js";
import { theme } from "herdr";
import {
  active,
  draftIssue,
  executionRunner,
  intakeAction,
  launchInput,
  startRunners,
  placement,
} from "../model.js";
import {
  button,
  controls,
  field,
  heading,
  note,
  path,
  row,
  notice,
  stack,
  section,
  short,
  text,
} from "./shared.js";

import { workFooter, workList, utcDate, tab, fact } from "./work-ui.js";
import { selector } from "./selector.js";

function fields(v, items) {
  const compact = v.workspaceWidth < 560;
  const line = compact ? stack() : row().flex_nowrap().gap(12).items_start();
  for (const [name, input] of items) {
    const control = field(name, input);
    line.child(compact ? control : control.flex_1());
  }
  return line;
}

function factoryState(v, body, remote) {
  const { state: s, draft: f } = v;
  const c = s.data.committed;
  if (c?.status === "review")
    body
      .child(
        notice(
          "Commit " +
            short(c.commit) +
            " changes the factory's " +
            c.changes.join(", ") +
            ". Review it before the next run.",
          "warning",
        ),
      )
      .child(
        row().child(
          button(
            "review-commit",
            "Review commit",
            (cx) => v.factoryAction(cx, "revision", c.revision),
            "",
            s.pending,
          ),
        ),
      );
  else if (c?.status === "invalid")
    body.child(
      notice("The committed factory can’t be used. " + c.message, "warning"),
    );
  else if (c?.status === "activated")
    body.child(
      notice(
        "Factory updated from commit " + short(c.commit) + ".",
        "success",
        theme().ansi2,
      ),
    );
  const local = s.data.repository?.activeChanges || [];
  if (!local.length || remote) {
    f.draftFactory = false;
    return;
  }
  body.child(
    section("UNCOMMITTED FACTORY")
      .child(
        note(
          local.slice(0, 4).join(", ") +
            (local.length > 4 ? " and " + (local.length - 4) + " more" : "") +
            (f.draftFactory
              ? " · This run uses your files on disk. The active factory stays the same."
              : " · Runs use the active factory until you commit."),
        ),
      )
      .child(
        row()
          .gap(5)
          .child(
            tab(
              "factory-active",
              "Active factory",
              (cx) => toggle(v, cx, "draftFactory", false),
              !f.draftFactory,
              s.pending,
            ),
          )
          .child(
            tab(
              "factory-draft",
              "Try my uncommitted factory",
              (cx) => toggle(v, cx, "draftFactory", true),
              !!f.draftFactory,
              s.pending,
            ),
          ),
      ),
  );
}

function toggle(v, cx, key, value) {
  v.draft[key] = value;
  v.state.notice = "";
  cx.notify();
}

function review(v, body) {
  const { preview: p } = v.state;
  const { task, daily } = p.input;
  body
    .child(
      section("DAILY SCHEDULE")
        .child(fact(v, "Schedule ID", daily.key))
        .child(fact(v, "Local time", daily.time + "  ·  " + daily.zone))
        .child(fact(v, "Task", task.task))
        .child(fact(v, "Acceptance", task.acceptance))
        .child(
          fact(
            v,
            "Factory",
            short(p.revision) + "  ·  generation " + p.input.generation,
          ),
        )
        .child(
          fact(
            v,
            "Limits",
            task.seconds +
              "s per stage  ·  " +
              v.state.data.graph.settings.maxAttempts +
              " attempts" +
              (task.bugId ? "  ·  " + task.bugId : ""),
          ),
        ),
    )
    .child(
      text(
        "Next times if enabled  ·  UTC",
        theme().foreground,
        15,
      ).font_semibold(),
    )
    .child(
      workList(
        p.next.map((time) =>
          row()
            .justify_between()
            .child(text(utcDate(time)))
            .child(note(time.slice(11, 16) + " UTC")),
        ),
      ),
    )
    .child(
      notice(
        "Enable separately in Schedules. Automatic dispatch requires the local launch agent and uses the latest commit." +
          (p.input.adapter === "codex"
            ? " Model calls may incur charges."
            : ""),
      ),
    );
  launchSettings(v, body, p.base, p.revision);
}

function launchSettings(v, body, base, revision) {
  const f = v.draft;
  body.child(
    row().child(
      button(
        "launch-details",
        f.details ? "Hide launch details" : "Launch details",
        (cx) => toggle(v, cx, "details", !f.details),
        "link",
      )
        .px(0)
        .text_color(theme().accent),
    ),
  );
  if (!f.details) return;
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
          (plan.branched
            ? [
                ...new Set(
                  plan.stages
                    .filter((st) => !st.offPath)
                    .map((st) => st.worker),
                ),
              ].join(", ")
            : plan.stages.map((st) => st.worker).join(" → ")),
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
  if (s.preview?.entry) return directPreview(v, body, s.preview);
  if (s.preview) return review(v, body);
  if (s.checkingInput) {
    body.child(heading(f.target ? "Checking target…" : "Checking schedule…"));
    return;
  }
  const demo = f.adapter === "demo";
  body.gap(f.daily || f.advanced ? 12 : 21);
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
        f.target && !f.daily && f.runner === undefined
          ? "Codex  ·  Read only"
          : "Codex  ·  " +
              b.settings.maxAttempts +
              " attempts  ·  Local branch only",
      ),
    );
  options.child(mode).child(
    row()
      .gap(5)
      .child(
        tab(
          "once",
          "Run once",
          (cx) => toggle(v, cx, "daily", false),
          !f.daily,
          s.pending,
        ),
      )
      .child(
        tab(
          "daily",
          "Daily schedule",
          (cx) => toggle(v, cx, "daily", true),
          f.daily,
          s.pending || !!f.replaces,
        ),
      ),
  );
  if (f.copiedFrom)
    body.child(
      notice(
        "Copied from “" +
          f.copiedFrom.title +
          "”" +
          (f.copiedFrom.reason
            ? ", which failed: " + f.copiedFrom.reason.replace(/\.?$/, ".")
            : ".") +
          (/\b(seconds?|time ?limit|timed out|timeout)\b/i.test(
            f.copiedFrom.reason ?? "",
          )
            ? " Edit the task or raise the time per stage in Advanced settings before you start."
            : " Fix that first, then edit the task if needed."),
      ),
    );
  body.child(options);
  const { runners, match, issue: machineIssue } = placement(d, f);
  if (!f.replaces && !f.daily && (runners.length || f.runner !== undefined)) {
    const targets = [
      { key: undefined, label: "This Mac" },
      ...(runners.length
        ? [{ key: null, label: "Automatic remote placement" }]
        : []),
      ...runners.map((runner) => ({
        key: runner.name,
        label: runner.name,
        meta:
          runner.label +
          " · " +
          (runner.issue ?? runner.snapshot.runner?.path ?? ""),
      })),
    ];
    body.child(
      selector(
        v,
        "execution-target",
        targets.find(({ key }) => key === f.runner)?.label ??
          "Runner unavailable",
        "monitor",
        targets.map(({ key, label, meta }) => ({
          id: "target-" + String(key),
          label,
          meta,
          selected: f.runner === key,
          pick: (cx) => toggle(v, cx, "runner", key),
        })),
        { field: true, disabled: s.pending, max: 260 },
      ),
    );
  }
  if (machineIssue) {
    body.child(notice(machineIssue, "warning"));
    if (match && !f.daily && !f.replaces && !f.target)
      body.child(
        button("automatic-placement", "Switch to automatic", (cx) =>
          toggle(v, cx, "runner", null),
        ),
      );
  } else if (!f.daily && f.runner !== undefined) {
    const selected =
      f.runner === null ? match : runners.find((r) => r.name === f.runner);
    if (selected) {
      const card = section("EXECUTION MACHINE")
        .child(
          text(
            (selected.busy ? "Queued when started · " : "Current match · ") +
              selected.name,
          ),
        )
        .child(
          note("One machine runs every stage, including checks and rework."),
        );
      if (f.runner === null)
        for (const entry of runners)
          card.child(
            row()
              .justify_between()
              .child(text(entry.name))
              .child(note(entry.label)),
          );
      body.child(card);
    }
  }
  if (!f.daily && !f.replaces && f.runner === undefined && b.entryOptions)
    startingPoint(v, body, b.entryOptions);
  if (f.replaces)
    body.child(
      note(
        "Replacement for " +
          f.replaces +
          " · Review the task before starting a new local run.",
      ),
    );
  if (
    !demo &&
    !f.daily &&
    f.runner === undefined &&
    !f.target &&
    d.sessionSupport === false
  ) {
    body.child(
      notice(
        "This Mac can’t resume the required Codex sessions. Update Codex or choose another machine.",
        "warning",
      ),
    );
    const requirements = section("WORKFLOW REQUIREMENTS");
    for (const stage of b.stages.filter(
      (s) => !s.offPath && s.mode === "inline",
    ))
      requirements.child(
        fact(v, stage.name, "Continue " + stage.worker + " session"),
      );
    body
      .child(requirements)
      .child(
        row().child(
          button(
            "recheck-sessions",
            "Check again",
            (cx) => v.refresh(cx),
            "",
            s.pending,
          ),
        ),
      );
  }
  const busy = d.runs.find(active);
  if (busy && !f.daily && f.runner === undefined)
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
  factoryState(v, body, f.daily || f.runner !== undefined);
  const files = d.dirtyFiles || [];
  if (d.dirty)
    body.child(
      notice(
        "Uncommitted changes stay out of this run. It starts from commit " +
          short(d.base) +
          (files.length
            ? ": " +
              files.slice(0, 5).join(", ") +
              (files.length > 5 ? " and " + (files.length - 5) + " more" : "")
            : "") +
          ".",
        "warning",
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
    body
      .child(field("What should change?", f.task, true, "auto"))
      .child(field("How will we know it works?", f.acceptance, true, "auto"));
    if (!d.codex && !f.daily)
      body.child(
        notice(
          "Codex was not found. Install the standalone CLI or set SHEEP_FACTORY_CODEX to its absolute path in Desktop. Your task stays in this form.",
          "error",
        ),
      );
    else if (!f.target && !f.advanced && !f.daily)
      body.child(
        note(
          "The foreman selects files after launch. Codex receives the task, project file names, selected file contents and review evidence.",
        ),
      );
  }
  if (f.daily)
    body.child(
      section("SAVE PAUSED")
        .child(
          fields(v, [
            ["Schedule ID", f.scheduleName],
            ["Daily time · HH:MM", f.time],
            ["IANA time zone", f.zone],
          ]),
        )
        .child(
          note(
            "Each run uses the latest commit. Review the next three times before saving.",
          ),
        ),
    );
  if (!demo) {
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
          note(
            f.advanced
              ? "Local branch only"
              : f.type.value() + "  ·  " + f.seconds.value() + "s per stage",
          ),
        ),
    );
    if (f.advanced) {
      body.child(
        section("ADVANCED SETTINGS")
          .child(
            fields(v, [
              ["Task type", f.type],
              ["Bug ID · optional", f.bugId],
              ["Seconds per stage · 1–300", f.seconds],
            ]),
          )
          .child(
            note(
              "Base " +
                short(d.base) +
                "  ·  Factory " +
                short(d.activeRevision) +
                "  ·  " +
                b.settings.maxAttempts +
                " attempts",
            ),
          ),
      );
      launchSettings(v, body, d.base, d.activeRevision);
    }
    if (f.daily || f.advanced)
      body.child(
        note(
          "Codex receives the task, project file names, selected file contents and review evidence." +
            (f.daily ? " Model calls may incur charges." : ""),
        ),
      );
  }
}

export function intakeActions(v) {
  const s = v.state,
    d = s.data,
    f = v.draft;
  const runner = executionRunner(f.runner, startRunners(d));
  const invalidRunner = !f.daily && runner !== f.runner;
  const refreshing = !f.daily && runner !== undefined && s.remotePoll;
  const busy = !f.daily && f.runner === undefined && d.runs.some(active);
  const unavailable =
    !f.daily && f.runner === undefined && f.adapter === "codex" && !d.codex;
  const issue =
    !f.daily &&
    f.runner === undefined &&
    f.adapter === "codex" &&
    !f.target &&
    d.sessionSupport === false
      ? "Session support unavailable"
      : invalidRunner
        ? "Choose an available runner or This Mac."
        : placement(d, f).issue
          ? "Launch blocked"
          : refreshing
            ? "Runner refresh in progress."
            : unavailable
              ? "Codex unavailable"
              : busy
                ? "Project busy"
                : draftIssue(launchInput(f, d));
  const blocked =
    !controls(v) ||
    s.loading ||
    !d.graph?.ready ||
    d.graph?.revision !== d.activeRevision ||
    !!issue;
  const hint = f.daily
    ? s.preview
      ? "Starts paused"
      : "Preview upcoming times."
    : f.adapter === "codex"
      ? "Model calls may incur charges."
      : "Local branch only";
  return workFooter(
    v,
    issue
      ? text(issue, unavailable ? theme().blocked : theme().muted, 12)
      : note(hint),
    row().child(
      button(
        f.daily && !s.preview ? "review-schedule" : "launch",
        intakeAction(f, s),
        (cx) => v.launch(cx),
        "primary",
        blocked,
      ),
    ),
  );
}
