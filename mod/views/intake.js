import {
  harnessIssue,
  launchGraph,
  usesKey,
  workerRows,
  workerSummary,
  signInAction,
  billingHint,
} from "./harnesses.js";
import { startingPoint, targetDetails, directPreview } from "./entry.js";
import { modelSummary } from "./model-picker.js";
import { planIssues } from "./model-checks.js";
import { theme } from "herdr";
import {
  draftIssue,
  executionRunner,
  intakeAction,
  launchInput,
  startRunners,
  placement,
} from "../model.js";
import {
  button,
  armed,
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

const sentence = (list) =>
  list.length > 1
    ? list.slice(0, -1).join(", ") + " and " + list.at(-1)
    : list[0];

function blocker(v) {
  const { data: d } = v.state,
    f = v.draft,
    c = d.committed;
  const local = !f.daily && f.runner === undefined;
  if (c?.status === "review")
    return {
      message:
        "Your last commit changes this workflow’s " +
        sentence(c.changes) +
        ". Review it before the next run.",
      reason: !f.daily && "Review the last commit to start.",
      id: "review-commit",
      label: "Review commit",
      act: (cx) => v.factoryAction(cx, "revision", c.revision),
    };
  if (c?.status === "invalid")
    return {
      message: "The workflow in your last commit can’t be used. " + c.message,
      reason: !f.daily && "Fix the workflow in your last commit to start.",
      id: "open-workflow-file",
      label: "Open factory.yaml",
      act: (cx) => v.showYaml(cx),
    };
  if (
    local &&
    f.adapter === "codex" &&
    !f.target &&
    d.sessionSupport === false &&
    (!launchGraph(v)?.workers ||
      (launchGraph(v).needsSessions &&
        workerRows(v).some((w) => w.type === "codex")))
  )
    return {
      message:
        "This Mac can’t resume the required Codex sessions. Update Codex or choose another machine.",
      reason: "Session support unavailable",
      sessions: true,
      id: "recheck-sessions",
      label: "Check again",
      act: (cx) => v.refresh(cx),
    };
  const { issue, hook, match } = placement(d, f);
  if (issue) {
    const automatic = match && !f.daily && !f.replaces && !f.target;
    const here = f.daily || f.runner === undefined;
    const removed =
      !f.daily && executionRunner(f.runner, startRunners(d)) !== f.runner;
    return {
      message: issue,
      reason: removed
        ? "Choose an available runner or This Mac."
        : hook
          ? "Fix the workflow’s hook to start."
          : here
            ? "This Mac can’t run this workflow."
            : "Choose another machine to start.",
      ...(automatic
        ? {
            id: "automatic-placement",
            label: "Switch to automatic",
            act: (cx) => toggle(v, cx, "runner", null),
          }
        : here
          ? {
              id: "open-workflow-file",
              label: "Open factory.yaml",
              act: (cx) => v.showYaml(cx),
            }
          : {}),
    };
  }
}

function blockerNotice(v, body, hit) {
  const box = notice(hit.message, "warning");
  const action =
    hit.act && button(hit.id, hit.label, hit.act, "", v.state.pending);
  if (action && !v.narrow) box.child(action.flex_none());
  body.child(box);
  if (action && v.narrow) body.child(row().child(action));
}

function workflowVersion(v, body, hidden) {
  const { state: s, draft: f } = v;
  const repo = s.data.repository;
  const files = repo?.uncommitted ?? repo?.activeChanges ?? [];
  if (!files.length || hidden) {
    f.draftFactory = false;
    return;
  }
  const more = files.length - 2;
  const names = more > 0 ? [...files.slice(0, 2), more + " more"] : files;
  body.child(
    (v.narrow ? stack() : row().flex_nowrap().justify_between())
      .gap(12)
      .child(
        stack()
          .gap(3)
          .flex_1()
          .child(text("Workflow version").font_medium())
          .child(
            note(
              sentence(names) +
                (files.length > 1 ? " have" : " has") +
                " changes you haven’t committed.",
            ),
          ),
      )
      .child(
        row()
          .gap(5)
          .flex_none()
          .child(
            tab(
              "factory-active",
              repo.activeCommitted === false ? "Active" : "Last commit",
              (cx) => toggle(v, cx, "draftFactory", false),
              !f.draftFactory,
              s.pending,
            ),
          )
          .child(
            tab(
              "factory-draft",
              "My edits",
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
    plan = launchGraph(v);
  if (!plan) return;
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
    .child(
      text(
        plan.settings.checks.map((c) => c.argv.join(" ")).join(", ") ||
          "No automated checks",
      ),
    );
  if (v.draft.adapter === "codex") {
    modelSummary(v, settings, plan, usesKey(v.state.harnesses?.codex?.auth));
    settings.child(
      note(
        "Workers  ·  " +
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
  const workers = workerRows(v);
  const compact = f.daily || f.advanced || (workers.length && v.narrow);
  body.gap(compact ? 12 : workers.length ? 15 : 21);
  const options = row().justify_between();
  const mode = row();
  if (d.demo || demo)
    for (const [key, title] of [
      ["demo", "Reminders demo"],
      ["codex", "Workers"],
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
  else {
    const attempts = b.settings.maxAttempts + " attempts";
    mode.child(
      note(
        f.target && !f.daily && f.runner === undefined
          ? "Worker  ·  Read only"
          : workers.length && v.narrow
            ? attempts + "  ·  Local"
            : [
                workers.length ? "This Mac" : "Workers",
                attempts,
                "Local branch only",
              ].join("  ·  "),
      ),
    );
  }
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
  const hit = blocker(v);
  if (hit) blockerNotice(v, body, hit);
  if (f.copiedFrom)
    body.child(
      notice(
        "Copied from “" +
          f.copiedFrom.title +
          "”" +
          (f.copiedFrom.discarded
            ? ", which you discarded."
            : f.copiedFrom.reason
              ? ", which failed: " + f.copiedFrom.reason.replace(/\.?$/, ".")
              : ".") +
          (f.copiedFrom.discarded
            ? " This run starts from your latest commit. Edit the task if needed."
            : /\b(seconds?|minutes?|time ?limit|timed out|timeout)\b/i.test(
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
  if (!machineIssue && !f.daily && f.runner !== undefined) {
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
  const entries =
    !f.daily && !f.replaces && f.runner === undefined && b.entryOptions;
  if (entries && demo) body.child(startingPoint(v, entries));
  if (entries) targetDetails(v, body, entries);
  if (f.replaces)
    body.child(
      note(
        "Replacement for " +
          f.replaces +
          " · Review the task before starting a new local run.",
      ),
    );
  if (hit?.sessions) {
    const requirements = section("WORKFLOW REQUIREMENTS");
    for (const stage of b.stages.filter(
      (s) => !s.offPath && s.mode === "inline",
    ))
      requirements.child(
        fact(v, stage.name, "Continue " + stage.worker + " session"),
      );
    body.child(requirements);
  }
  const committed = d.committed;
  workflowVersion(
    v,
    body,
    f.daily ||
      f.runner !== undefined ||
      ["review", "invalid"].includes(committed?.status),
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
      for (const issue of planIssues(
        s.catalog,
        launchGraph(v) ?? { stages: [] },
        usesKey(s.harnesses?.codex?.auth),
      ))
        body.child(text(issue, theme().blocked, 12));
    body
      .child(field("What should change?", f.task, true, "auto"))
      .child(field("How will we know it works?", f.acceptance, true, "auto"));
    workerSummary(v, body, workers);
    if (!d.graph.workers && !d.codex && !f.daily)
      body.child(
        notice(
          "Codex was not found. Install the standalone CLI or set SHEEP_FACTORY_CODEX to its absolute path in Desktop. Your task stays in this form.",
          "error",
        ),
      );
    else if (!f.target && !f.advanced && !f.daily) {
      const providers = [
        ...new Set(
          workers.map((w) =>
            w.type === "claude-code" ? "Anthropic" : "OpenAI",
          ),
        ),
      ];
      body.child(
        note(
          (sentence(providers) || "Selected providers") +
            (providers.length === 1 ? " receives" : " receive") +
            " the task, project file names, files selected by the foreman and review evidence.",
        ),
      );
    }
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
              : f.type.value() +
                  "  ·  " +
                  f.seconds.value() +
                  "s per stage" +
                  (f.target
                    ? "  ·  Starts at " + (f.target.worker ?? f.target.stage)
                    : ""),
          ),
        ),
    );
    if (f.advanced) {
      const settings = section("ADVANCED SETTINGS");
      if (entries)
        settings.child(
          stack()
            .gap(8)
            .child(note("Start from"))
            .child(startingPoint(v, entries)),
        );
      body.child(
        settings
          .child(
            fields(v, [
              ["Task type", f.type],
              ["Bug ID · optional", f.bugId],
              ["Seconds per stage · 1–1800", f.seconds],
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
      launchSettings(
        v,
        body,
        d.base,
        launchGraph(v)?.revision ?? d.activeRevision,
      );
    }
    if (f.daily || f.advanced)
      body.child(
        note(
          "Selected providers receive the task, project file names, selected file contents and review evidence." +
            (f.daily ? " Model calls may incur charges." : ""),
        ),
      );
  }
  if (hit) return;
  if (committed?.status === "activated")
    body.child(
      note("Workflow updated from commit " + short(committed.commit) + "."),
    );
}

export function launchState(v) {
  const s = v.state,
    d = s.data,
    f = v.draft;
  const runner = executionRunner(f.runner, startRunners(d));
  const invalidRunner = !f.daily && runner !== f.runner;
  const refreshing = !f.daily && runner !== undefined && s.remotePoll;
  const hit = blocker(v);
  const unavailable =
    !f.daily &&
    f.runner === undefined &&
    f.adapter === "codex" &&
    harnessIssue(v);
  const issue =
    (f.draftFactory && d.draftIssue) ||
    hit?.reason ||
    (!f.daily && f.runner === undefined && f.adapter === "codex"
      ? mcpIssue(d, f)
      : null) ||
    (invalidRunner
      ? "Choose an available runner or This Mac."
      : refreshing
        ? "Runner refresh in progress."
        : unavailable
          ? unavailable
          : draftIssue(launchInput(f, d)));
  const blocked =
    !controls(v) ||
    s.loading ||
    !d.graph?.ready ||
    d.graph?.revision !== d.activeRevision ||
    !!issue;
  return { issue, blocked, hit, unavailable };
}
export function intakeActions(v) {
  const s = v.state,
    f = v.draft;
  const { issue, blocked, hit, unavailable } = launchState(v);
  const launch = button(
    f.daily && !s.preview ? "review-schedule" : "launch",
    intakeAction(f, s),
    (cx) => v.launch(cx),
    "primary",
    blocked,
    blocked || v.narrow ? "" : "⌘↩",
  );
  if (armed(v, "launch")) launch.border_2().border_color(theme().accent);
  const workers = workerRows(v);
  const hint = f.daily
    ? s.preview
      ? "Starts paused"
      : "Preview upcoming times."
    : f.adapter === "codex"
      ? billingHint(workers, v.narrow)
      : "Local branch only";
  return workFooter(
    v,
    issue
      ? text(
          issue,
          hit?.reason
            ? theme().foreground
            : unavailable
              ? theme().ansi3
              : theme().muted,
          12,
        )
      : note(hint),
    signInAction(v, row(), workers).child(launch),
    v.narrow && (!!issue || !workers.length),
  );
}

function mcpIssue(d, f) {
  const blocked = (d.mcpServers ?? []).find(
    (m) =>
      !["ready", "unchecked"].includes(m.state) &&
      (f.target?.worker
        ? m.workers?.includes(f.target.worker)
        : m.workflow !== false),
  );
  if (!blocked) return null;
  const verb = {
    approve: "Approve " + blocked.name,
    token: "Add the token for " + blocked.name,
    signin: "Sign in to " + blocked.name,
    missing: "Set up " + blocked.name,
  }[blocked.state];
  return verb + " in MCP servers to start.";
}
