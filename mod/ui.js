import { div } from "gpui-kit";
import { Button, Input, Textarea, Editor, v_flex, h_flex } from "gpui-base";
import { theme, run, terminals } from "herdr";
import {
  active,
  inbox,
  elapsed,
  label,
  terminalFor,
  chunkLines,
} from "./model.js";

const short = (id) => id?.slice(0, 10) || "Unbound";
const row = () => h_flex().items_center().flex_wrap().gap(8).min_w(0);
const stack = () => v_flex().gap(8).flex_none().min_w(0);
function text(value, color = theme().foreground, size = 13) {
  return div().min_w(0).text_size(size).text_color(color).child(String(value));
}
function note(value) {
  return text(value, theme().muted, 12);
}
function heading(value) {
  return text(value, theme().foreground, 17).font_semibold();
}
function section(title) {
  const t = theme();
  return stack()
    .p(14)
    .rounded(9)
    .bg(t.background)
    .border_1()
    .border_color(t.border)
    .child(text(title, t.muted, 11).font_semibold());
}
function button(id, title, click, style = "", disabled = false) {
  const t = theme(),
    primary = style === "primary",
    selected = style === "selected";
  return Button.new(id)
    .h(31)
    .px(11)
    .rounded(6)
    .text_size(12)
    .font_medium()
    .tab_stop(true)
    .bg(primary ? t.solid : selected ? t.selected : t.raised)
    .text_color(
      primary
        ? t.solid_foreground
        : style === "danger"
          ? t.ansi1
          : t.foreground,
    )
    .disabled(disabled)
    .opacity(disabled ? 0.45 : 1)
    .cursor_pointer()
    .hover((s) => s.opacity(0.8))
    .on_click((_e, cx) => {
      if (!disabled) click(cx);
    })
    .child(title);
}
function field(title, state, multi = false) {
  const t = theme();
  return stack()
    .child(note(title))
    .child(
      (multi ? Textarea : Input)
        .new(state)
        .h(multi ? 62 : 34)
        .min_w(0)
        .px(9)
        .rounded(6)
        .text_size(13)
        .text_color(t.foreground)
        .bg(t.background)
        .border_1()
        .border_color(t.input),
    );
}
function badge(state) {
  const t = theme();
  const color =
    state === "accepted"
      ? t.done
      : ["inspection", "exhausted", "failed"].includes(state)
        ? t.blocked
        : state === "await_owner"
          ? t.accent
          : t.foreground;
  return text(label(state), color, 11)
    .font_semibold()
    .bg(t.raised)
    .px(8)
    .py(4)
    .rounded(5);
}
function path(value, narrow) {
  return note(chunkLines(value, narrow ? 32 : 72).join("\n")).font_family(
    "Menlo",
  );
}
function controls(v) {
  const s = v.state;
  return !s.pending && s.online && s.confirmed;
}
function project(v, body) {
  const s = v.state,
    d = s.data;
  const card = section("LOCAL PROJECT")
    .child(heading(d.root.split("/").pop()))
    .child(path(d.root, v.narrow))
    .child(
      note(
        [
          d.machine,
          short(d.base),
          d.dirty ? "Uncommitted changes" : "Clean checkout",
        ].join("   ·   "),
      ),
    )
    .child(
      text(
        d.activeRevision
          ? d.graph?.name + "   ·   " + short(d.activeRevision)
          : "No active revision",
      ),
    );
  const c = row().child(
    button(
      "confirm",
      "Use this project",
      (cx) => v.confirmProject(cx),
      "primary",
      !s.online || s.pending,
    ),
  );
  card
    .child(
      note(
        "Only committed files enter a delivery. New work stays in a separate Git worktree.",
      ),
    )
    .child(c);
  body.child(card);
}
function listing(v, body, cx) {
  const s = v.state,
    d = s.data,
    isInbox = s.page === "Inbox",
    items = isInbox ? inbox(d.runs) : d.runs;
  body.child(heading(isInbox ? "Waiting for you" : "Delivery history"));
  if (!items.length) {
    body.child(
      section(isInbox ? "INBOX CLEAR" : "NO RUNS YET")
        .child(
          text(
            isInbox
              ? "Patches and inspection requests will appear here."
              : "Start a bounded task to see its progress here.",
          ),
        )
        .child(
          note(
            d.activeRevision
              ? "Open New run to review the launch settings."
              : "Select a factory revision in Blueprint first.",
          ),
        ),
    );
  }
  for (const r of items) {
    const meta = [
      label(r.stage),
      "Attempt " + r.attempt,
      elapsed(r, d.refreshed),
      short(r.revision),
    ].join("   ·   ");
    const card = section(r.runId)
      .child(text(r.title).font_semibold())
      .child(note(meta));
    if (r.branch) card.child(path(r.branch, v.narrow));
    const open = button(
      "open-" + r.runId,
      r.state === "await_owner" ? "Review patch" : "Inspect",
      (cx) => v.navigate(cx, s.page, r.runId),
      r.state === "await_owner" ? "primary" : "",
      s.pending,
    );
    card.child(
      row()
        .justify_between()
        .child(badge(r.state))
        .child(open.track_focus(v.rowFocus.get(r.runId))),
    );
    body.child(card);
  }
}
function blueprint(v, body) {
  const s = v.state,
    d = s.data,
    b = d.graph;
  body.child(
    row()
      .justify_between()
      .child(heading("Blueprint"))
      .child(
        button(
          "import",
          "Validate & import…",
          (cx) => v.chooseFactory(cx),
          "",
          !controls(v),
        ),
      ),
  );
  if (!d.revisions.length) {
    body.child(
      text(
        "Choose a local directory containing factory.yaml. Review the imported blueprint before binding it to this checkout.",
      ),
    );
    body.child(
      button(
        "setup-options",
        "More setup options",
        (cx) => v.setup(cx, null),
        "",
        s.pending,
      ),
    );
    return;
  }
  const choices = row();
  for (const entry of d.revisions) {
    const title =
      short(entry.digest) +
      (entry.digest === d.activeRevision ? " · Active" : "");
    choices.child(
      button(
        "revision-" + entry.digest,
        title,
        (cx) => v.navigate(cx, "Blueprint", null, entry.digest),
        entry.digest === b?.revision ? "selected" : "",
        s.pending,
      ),
    );
  }
  body.child(choices);
  if (d.diagnostic) body.child(text(d.diagnostic, theme().blocked));
  if (!b) return;
  const actions = row().child(
    button(
      "validate",
      "Validate snapshot",
      (cx) => v.refresh(cx),
      "",
      s.pending,
    ),
  );
  if (!d.activeRevision) {
    body.child(
      note(
        "Review the stages and sources below. Binding enables New run for this checkout.",
      ),
    );
    actions.child(
      button(
        "bind",
        "Bind revision",
        (cx) => v.submit(cx, { command: "bind", revision: b.revision }),
        "primary",
        !controls(v) || !b.ready,
      ),
    );
  }
  body.child(
    section(b.name)
      .child(path(b.revision, v.narrow))
      .child(
        b.source
          ? path("Source · " + b.source, v.narrow)
          : note("Stored factory revision"),
      )
      .child(
        text(
          b.stages.map((x) => x.name).join("   →   ") + "   →   Owner",
        ).font_semibold(),
      )
      .child(
        note(
          [
            b.ready ? "Validated" : "Unavailable",
            b.settings.checks.map((c) => c.id).join(", "),
            b.settings.maxAttempts + " attempts",
            b.settings.shadowThreshold === undefined
              ? "Shadow scoring off"
              : "Shadow threshold " + b.settings.shadowThreshold,
          ].join("   ·   "),
        ),
      )
      .child(actions),
  );
  for (const [index, stage] of b.stages.entries()) {
    const card = section(
      "0" + (index + 1) + "   /   " + stage.name.toUpperCase(),
    )
      .child(
        text(
          [stage.worker, stage.role, stage.model]
            .filter(Boolean)
            .join("   ·   "),
        ).font_semibold(),
      )
      .child(text(stage.prompt));
    for (const [name, source] of Object.entries(stage.skills))
      card.child(path(name + "  →  " + source, v.narrow));
    for (const gate of Object.values(stage.gates || {}))
      card.child(note("Owner gate   ·   " + gate.prompt));
    if (Array.isArray(stage.to))
      for (const edge of stage.to)
        card.child(note("→ " + edge.stage + "   " + edge.when));
    body.child(card);
  }
  const files = section("IMPORTED SOURCES");
  for (const [index, name] of b.sources.entries()) {
    files.child(
      row()
        .child(
          button(
            "source-" + index,
            "View",
            (cx) => v.inspectSource(cx, b.revision, index),
            "",
            !s.online,
          ),
        )
        .child(path(name, v.narrow)),
    );
    if (s.source === b.revision + "-" + index)
      files.child(
        s.filename
          ? Editor.new(v.source).h(210).min_w(0)
          : note("Loading source…"),
      );
  }
  body.child(files);
}
function intake(v, body) {
  const s = v.state,
    d = s.data,
    b = d.graph,
    f = v.draft;
  if (!b || b.revision !== d.activeRevision || !b.ready || !f) {
    body.child(text("Select and validate the active revision in Blueprint."));
    return;
  }
  const demo = f.adapter === "demo",
    busy = d.runs.find(active);
  body.child(heading("New run"));
  const mode = row();
  for (const [id, name, enabled] of [
    ["demo", "Reminders demo", d.demo],
    ["codex", "Codex", d.codex],
  ]) {
    mode.child(
      button(
        "mode-" + id,
        name,
        (cx) => {
          if (f.adapter !== id) v.newDraft(id);
          cx.notify();
        },
        f.adapter === id ? "selected" : "",
        !enabled || s.pending,
      ),
    );
  }
  body.child(mode);
  if (demo && d.demo) {
    body.child(
      section("BUG FIX   /   DETERMINISTIC WORKERS")
        .child(text(d.demo.task))
        .child(note(d.demo.acceptance))
        .child(path(d.demo.files.join(", "), v.narrow))
        .child(note("No model request. Each stage has a 30 second limit.")),
    );
  } else {
    if (!d.codex)
      body.child(
        text(
          "Set HERDR_FACTORY_CODEX in the Desktop environment to enable model runs.",
          theme().blocked,
        ),
      );
    body
      .child(field("Task type", f.type))
      .child(
        field(
          "Bug ID · Optional, use the same ID for related variants",
          f.bugId,
        ),
      )
      .child(field("Task", f.task, true))
      .child(field("Acceptance case", f.acceptance, true))
      .child(
        field(
          "Allowed writes   ·   Comma-separated files including a new test like retry.test.mjs",
          f.files,
        ),
      )
      .child(field("Seconds per stage   ·   1–300", f.seconds))
      .child(
        note(
          "Codex receives the task, approved file contents and review evidence. API usage can incur charges.",
        ),
      );
  }
  body.child(
    section("LAUNCH SETTINGS")
      .child(path("Base " + d.base, v.narrow))
      .child(text(b.stages.map((st) => st.worker).join("  →  ")))
      .child(
        note(
          b.settings.checks.map((c) => c.argv.join(" ")).join(", ") +
            "   ·   " +
            b.settings.maxAttempts +
            " attempts   ·   Local branch only",
        ),
      ),
  );
  if (busy)
    body.child(
      text(
        "Finish " + busy.runId + " before launching another delivery.",
        theme().blocked,
      ),
    );
  body.child(
    row().child(
      button(
        "launch",
        s.pending ? "Starting…" : "Start delivery",
        (cx) => v.launch(cx),
        "primary",
        !controls(v) || !!busy || !(demo ? d.demo : d.codex),
      ),
    ),
  );
  body.child(
    section("DAILY SCHEDULE")
      .child(
        note(
          "Save this task paused. Review upcoming times in Projects before enabling. Automatic dispatch requires the local launch agent.",
        ),
      )
      .child(field("Schedule ID", f.scheduleName))
      .child(field("Daily time · HH:MM", f.time))
      .child(field("Time zone · e.g. Europe/Belgrade", f.zone))
      .child(
        button(
          "save-schedule",
          "Save paused schedule",
          (cx) => v.launch(cx, true),
          "",
          !controls(v),
        ),
      ),
  );
}
function timeline(v, body, r) {
  const available = terminals();
  const stream = section("TIMELINE");
  for (const e of r.events) {
    const stamp = e.occurred.slice(11, 19) + " UTC   ·   Attempt " + e.attempt;
    const item = row()
      .child(note(stamp))
      .child(
        text(
          (e.terminal && e.stage ? label(e.stage) + "   ·   " : "") +
            label(e.event),
        ),
      );
    if (e.terminal && ["bound", "launched"].includes(e.event)) {
      if (terminalFor(e, available))
        item.child(
          button("terminal-" + e.version, "Open " + e.terminal, () => {
            if (terminalFor(e, terminals()))
              run("terminal.peek", { terminal: e.terminal });
          }),
        );
      else item.child(note(e.terminal + " unavailable"));
    }
    stream.child(item);
    if (e.decision && e.reason) stream.child(text(e.reason, theme().muted));
  }
  body.child(stream);
}
function detail(v, body, r) {
  const s = v.state,
    t = theme();
  body.child(
    row()
      .child(
        button(
          "back",
          "← " + s.page,
          (cx) => v.navigate(cx, s.page),
          "",
          s.pending,
        ),
      )
      .child(badge(r.state))
      .child(
        note(
          "Attempt " +
            r.attempt +
            " / " +
            r.limit +
            "   ·   " +
            r.adapter +
            "   ·   " +
            label(r.stage),
        ),
      ),
  );
  body
    .child(heading(r.task.task))
    .child(text(r.task.acceptance))
    .child(
      note(
        [
          r.taskType || "Bug fix",
          r.runId,
          "Revision " + short(r.revision),
        ].join("   ·   "),
      ),
    )
    .child(path("Base " + r.base, v.narrow));
  if (r.reason || r.issue) body.child(text(r.issue || r.reason, t.blocked));
  if (r.branch)
    body.child(
      section(
        r.state === "accepted" ? "RETAINED BRANCH" : "PENDING BRANCH",
      ).child(path(r.branch, v.narrow)),
    );
  const ops = row();
  for (const [command, title, states] of [
    ["resume", "Resume", ["inspection", "running", "canceling", "accepting"]],
    ["cancel", "Cancel delivery", ["running", "inspection"]],
  ]) {
    if (states.includes(r.state))
      ops.child(
        button(
          command,
          title,
          (cx) =>
            v.submit(cx, {
              command,
              runId: r.runId,
              expectedVersion: r.version,
            }),
          command === "cancel" ? "danger" : "",
          !controls(v),
        ),
      );
  }
  body.child(ops);
  if (r.candidate) {
    const patch = section("PATCH").child(path(r.candidate.digest, v.narrow));
    if (r.summary) patch.child(text(r.summary));
    patch.child(
      Editor.new(v.editors.diff).min_w(0).h(235).rounded(6).bg(t.background),
    );
    body.child(patch);
  }
  for (const [key, title, expected] of [
    ["regression", "Regression on base", 1],
    ["check", "Candidate suite", 0],
  ]) {
    const check = r[key];
    if (check)
      body.child(
        section(title.toUpperCase())
          .child(
            text(
              [
                check.exit === expected
                  ? expected
                    ? "Failure reproduced"
                    : "Passed"
                  : expected
                    ? "Failure not reproduced"
                    : "Failed",
                check.durationMs + " ms",
                check.nodeVersion,
              ].join("   ·   "),
              check.exit === expected ? t.done : t.blocked,
            ),
          )
          .child(Editor.new(v.editors[key]).min_w(0).h(115).bg(t.background)),
      );
  }
  if (r.review) {
    const review = section("INDEPENDENT REVIEW").child(text(r.review.summary));
    for (const finding of r.review.findings)
      review.child(
        text(
          label(finding.severity) + "   ·   " + finding.evidence,
          finding.severity === "blocking" ? t.blocked : t.foreground,
        ),
      );
    body.child(review);
  }
  if (["await_owner", "exhausted"].includes(r.state)) {
    const card = section("OWNER DECISION");
    if (r.gate) card.child(path("Evidence " + r.gate.evidenceDigest, v.narrow));
    card.child(field("Feedback or reason", v.reason));
    const kinds = row().child(note("Reason for rework or discard"));
    for (const [id, name] of [
      ["defect", "Confirmed defect"],
      ["scope", "Scope change"],
      ["other", "Other"],
    ]) {
      kinds.child(
        button(
          "reason-" + id,
          name,
          (cx) => {
            v.reasonKind = id;
            cx.notify();
          },
          v.reasonKind === id ? "selected" : "",
          s.pending,
        ),
      );
    }
    card.child(kinds);
    const actions = row();
    if (r.state === "await_owner") {
      actions.child(
        button(
          "accept",
          "Accept locally",
          (cx) => v.decide(cx, r, "accept"),
          "primary",
          !controls(v) || !r.canAccept,
        ),
      );
      actions.child(
        button(
          "rework",
          r.attempt === r.limit ? "Mark exhausted" : "Request rework",
          (cx) => v.decide(cx, r, "rework"),
          "",
          !controls(v) || !!r.issue,
        ),
      );
    }
    actions.child(
      button(
        "discard",
        "Discard",
        (cx) => v.decide(cx, r, "discard"),
        "danger",
        !controls(v),
      ),
    );
    body.child(card.child(actions));
  }
  if (r.quality) {
    for (const [i, g] of r.quality.gates.entries()) {
      if (!g.action) continue;
      const score = g.shadow;
      const card = section("REVIEWED ATTEMPT " + g.attempt)
        .child(path(g.digest, v.narrow))
        .child(
          text(
            [label(g.action), g.reasonKind, g.reason]
              .filter(Boolean)
              .join(" · "),
          ),
        )
        .child(note("Owner decision " + g.decided));
      if (score.status === "scored") {
        card
          .child(
            heading(
              "Shadow " + score.label + "   " + score.value + "/" + score.scale,
            ),
          )
          .child(
            note(
              score.version +
                " · threshold " +
                score.threshold +
                " · " +
                score.at,
            ),
          )
          .child(text(score.rubric))
          .child(note(score.rationale));
      } else card.child(note("Shadow · " + label(score.status)));
      if (g.attempt !== r.attempt || g.digest !== r.candidate?.digest) {
        const item = r.quality.evidence[i];
        card.child(
          button(
            "evidence-" + g.gateId,
            s.expanded === g.gateId
              ? "Hide prior evidence"
              : "Inspect prior evidence",
            (cx) => {
              s.expanded = s.expanded === g.gateId ? null : g.gateId;
              cx.notify();
            },
          ),
        );
        if (s.expanded === g.gateId)
          card.child(
            path(
              [
                item.candidate.diff,
                item.regression.log,
                item.check.log,
                item.review.summary,
                ...item.review.findings.map((f) => f.evidence),
              ].join("\n"),
              v.narrow,
            ),
          );
      }
      body.child(card);
    }
    const task = r.quality.taskScore;
    if (task)
      body.child(
        section("COMPLETED TASK")
          .child(text(task.name + " · " + (task.label || task.status)))
          .child(note(task.model + " · " + (task.latencyMs ?? "—") + " ms"))
          .child(text(task.rationale || task.rubric)),
      );
    for (const c of r.quality.corrections)
      body.child(text("Later correction · " + c.reason, t.blocked));
  }
  timeline(v, body, r);
}

export function renderPanel(v, cx) {
  const t = theme(),
    s = v.state,
    d = s.data;
  const panel = v_flex()
    .id("factory-panel")
    .size_full()
    .min_w(0)
    .bg(t.surface)
    .text_color(t.foreground)
    .track_focus(v.rootFocus)
    .on_size_change((size, cx) => {
      const narrow = size.width < 520;
      if (v.narrow !== narrow) {
        v.narrow = narrow;
        cx.notify();
      }
    })
    .on_key_down((e, cx) => v.keyboard(cx, e.keystroke));
  const bar = row().p(14).bg(t.chrome).justify_between();
  bar.child(
    row()
      .child(
        text("HF", t.solid_foreground, 12)
          .font_semibold()
          .bg(t.solid)
          .p(7)
          .rounded(7),
      )
      .child(heading("Herdr Factory")),
  );
  bar.child(
    row()
      .child(
        note(
          s.pending
            ? "Saving…"
            : s.loading
              ? "Updating…"
              : s.online
                ? "Synced"
                : "Offline",
        ),
      )
      .child(
        button(
          "refresh",
          "Refresh",
          (cx) => {
            if (!v.sync(cx)) v.refresh(cx);
          },
          "",
          s.pending,
        ),
      ),
  );
  panel.child(bar);
  const body = v_flex()
    .id(
      "factory-" + (s.selected || (s.page === "Improve" && s.setup) || s.page),
    )
    .flex_1()
    .min_h(0)
    .min_w(0)
    .gap(13)
    .p(v.narrow ? 12 : 20)
    .overflow_y_scrollbar();
  if (!s.location.cwd)
    body
      .child(
        heading(s.location.remote ? "Local projects only" : "Open a project"),
      )
      .child(
        note(
          "Choose a local Herdr space with a Git checkout and at least one commit.",
        ),
      );
  if (s.error)
    body
      .child(text(s.error, t.blocked))
      .child(
        note(
          d
            ? "Last refresh " +
                d.refreshed +
                " · Writes disabled until reconnect."
            : "Refresh to reconnect.",
        ),
      );
  if (s.notice) body.child(text(s.notice, t.blocked));
  if (d && !s.confirmed) project(v, body);
  if (d && s.confirmed) {
    const meta = stack()
      .px(15)
      .py(10)
      .bg(t.chrome)
      .child(path(d.root, v.narrow))
      .child(
        note(
          [
            d.machine,
            d.dirty ? "Uncommitted changes" : "Clean",
            short(d.activeRevision),
          ].join("   ·   "),
        ),
      );
    const tabs = row();
    for (const page of [
      "Projects",
      "Inbox",
      "Runs",
      "Blueprint",
      "Quality",
      "Improve",
      "New run",
    ]) {
      const title =
        page === "Inbox"
          ? "Inbox  " + inbox(d.runs).length
          : page === "New run"
            ? "+ New run"
            : page;
      tabs.child(
        button(
          "tab-" + page,
          title,
          (cx) => v.navigate(cx, page),
          page === s.page ? "selected" : page === "New run" ? "primary" : "",
          s.pending || (page === "New run" && !d.activeRevision),
        ),
      );
    }
    panel.child(meta.child(tabs));
    if (s.selected) {
      if (d.detail?.runId === s.selected) detail(v, body, d.detail);
      else body.child(note("Loading run…"));
    } else if (s.page === "Projects") projectList(v, body);
    else if (s.page === "Blueprint") blueprint(v, body);
    else if (s.page === "Quality") qualityView(v, body);
    else if (s.page === "Improve") improveView(v, body);
    else if (s.page === "New run") intake(v, body);
    else listing(v, body, cx);
  }
  if (!d && s.loading) body.child(note("Reading the active checkout…"));
  return panel.child(body).child(
    row()
      .justify_between()
      .px(15)
      .py(9)
      .bg(t.chrome)
      .child(
        note(
          d
            ? "Updated " + d.refreshed.slice(11, 19) + " UTC"
            : "Local delivery",
        ),
      )
      .child(note("⌘R  Refresh     ⌘[  Back")),
  );
}

function qualityView(v, body) {
  const s = v.state,
    q = s.data.quality;
  if (!q) return body.child(note("Loading quality…"));
  const filters = section(
    "QUALITY   /   " + (q.taskCount ?? q.cases.length) + " TASKS",
  );
  const cohorts = row();
  for (const [id, title] of [
    ["production", "Production"],
    ["demo", "Demo"],
  ])
    cohorts.child(
      button(
        "cohort-" + id,
        title,
        (cx) => v.filterQuality(cx, id),
        q.filters.cohort === id ? "selected" : "",
        s.loading,
      ),
    );
  filters.child(cohorts);
  for (const line of [
    [
      ["taskType", "Task type"],
      ["revision", "Revision prefix"],
      ["evaluator", "Evaluator"],
    ],
    [
      ["from", "From · UTC"],
      ["to", "Through · UTC"],
    ],
  ]) {
    const fields = row();
    for (const [id, title] of line)
      fields.child(field(title, v.filters[id]).w(162));
    filters.child(fields);
  }
  filters.child(
    row()
      .child(
        button(
          "filter",
          "Apply filters",
          (cx) => v.filterQuality(cx, q.filters.cohort),
          "primary",
          s.loading,
        ),
      )
      .child(
        button(
          "clear",
          "Reset",
          (cx) => {
            for (const f of Object.values(v.filters)) f.set_value("");
            v.filterQuality(cx, q.filters.cohort);
          },
          "",
          s.loading,
        ),
      )
      .child(note("Dates use YYYY-MM-DD")),
  );
  body.child(filters);
  if (q.trend?.length) {
    const trend = section("MONTHLY OUTCOMES   /   UTC");
    const rate = (m) =>
      m.value === null
        ? "—"
        : Math.round(m.value * 100) +
          "% (" +
          m.numerator.length +
          "/" +
          m.denominator.length +
          ")";
    for (const t of q.trend.slice(-6))
      trend.child(
        text(
          t.month +
            "    First pass " +
            rate(t.firstPass) +
            "    Agreement " +
            rate(t.agreement),
        ),
      );
    body.child(trend);
  }
  if (!q.cases.length) {
    body
      .child(heading("No matching deliveries"))
      .child(
        note(
          q.filters.cohort === "production"
            ? "Choose Demo to inspect fixture results."
            : "Run the reminders demo to collect evidence.",
        ),
      );
    return;
  }
  const names = {
    firstPass: "First-pass acceptance",
    coverage: "Shadow coverage",
    precision: "Precision",
    falsePositives: "False positives",
    goodHeld: "Good changes held",
    agreement: "Agreement",
  };
  const card = section("OUTCOMES   /   SELECT A COUNT TO INSPECT TASKS");
  let selected = null;
  const count = (id, title, ids) => {
    if (s.metric === id) selected = new Set(ids);
    return button(
      "cases-" + id,
      title,
      (cx) => {
        s.metric = s.metric === id ? null : id;
        cx.notify();
      },
      s.metric === id ? "selected" : "",
    );
  };
  for (const [key, name] of Object.entries(names)) {
    const m = q.metrics[key];
    card.child(
      row()
        .child(text(name).w(175))
        .child(
          heading(m.value === null ? "—" : Math.round(m.value * 100) + "%").w(
            60,
          ),
        )
        .child(count(key, name + " · " + m.numerator.length, m.numerator))
        .child(
          count(key + "-all", "of " + m.denominator.length, m.denominator),
        ),
    );
  }
  const c = q.cost;
  card.child(
    row()
      .child(
        text(
          "Cost per acceptance · " +
            (c.perAccepted === null
              ? "Unknown"
              : "$" + c.perAccepted.toFixed(2)) +
            (c.complete ? "" : " · incomplete"),
        ),
      )
      .child(
        count("cost", c.known + "/" + c.attempts + " costs", c.contributors),
      )
      .child(count("accepted", c.accepted.length + " accepted", c.accepted)),
  );
  card.child(
    row()
      .child(
        text(
          "Median review · " +
            (q.medianReviewMs === null
              ? "—"
              : (q.medianReviewMs / 1000).toFixed(1) + " s"),
        ),
      )
      .child(
        count(
          "reviews",
          q.reviews.length + " reviews",
          q.reviews.map((r) => r.runId),
        ),
      ),
  );
  body.child(card);
  const gaps = row();
  for (const [key, ids] of Object.entries(q.gaps))
    if (ids.length)
      gaps.child(
        count(
          "gap-" + key,
          (key === "taskScoreGaps" ? "Task score gaps" : label(key)) +
            " · " +
            ids.length,
          ids,
        ),
      );
  body.child(
    section("COVERAGE GAPS AND CORRECTIONS")
      .child(gaps)
      .child(
        note(
          "Only on-time first candidates with known outcomes count toward agreement.",
        ),
      ),
  );
  const cases = q.cases.filter((item) => !selected || selected.has(item.runId));
  body.child(
    row()
      .child(heading("Evidence · " + cases.length))
      .child(
        button("all-cases", "All tasks", (cx) => {
          s.metric = null;
          cx.notify();
        }),
      ),
  );
  for (const item of cases) {
    const g = item.gates[0],
      score = g?.shadow;
    body.child(
      section(item.taskType + "   /   " + item.started.slice(0, 10))
        .child(
          row()
            .child(
              button("evidence-" + item.runId, item.runId, (cx) =>
                v.navigate(cx, "Quality", item.runId),
              ),
            )
            .child(badge(item.state))
            .child(note(short(item.revision) + " · " + item.evaluator)),
        )
        .child(
          text(
            [
              g?.action || (!g ? "No candidate" : "Awaiting decision"),
              g?.reasonKind,
              score?.status === "scored" ? score.label : score?.status,
              item.taskScore?.label || item.taskScore?.status,
            ]
              .filter(Boolean)
              .join(" · "),
          ),
        ),
    );
  }
}

function replayView(v, body, report, example = false) {
  const card = section(
    (example ? "SYNTHETIC   /   " : "REPLAY   /   ") + report.pairs + " PAIRS",
  );
  card.child(
    row()
      .child(heading(label(report.status)))
      .child(note("Model cost $0 · " + report.changed.length + " changes")),
  );
  const a = report.baseline,
    b = report.candidate;
  for (const [key, title] of [
    ["threshold", "Threshold"],
    ["recommendations", "Recommendations"],
    ["falsePositives", "False positives"],
    ["goodHeld", "Good changes held"],
  ]) {
    card.child(
      row()
        .child(text(title).w(168))
        .child(heading(a[key] + "   →   " + b[key])),
    );
  }
  for (const reason of report.reasons)
    card.child(text(reason, theme().blocked));
  if (report.regressions.length)
    card.child(
      text(
        "Additional good holds · " + report.regressions.join(", "),
        theme().blocked,
      ),
    );
  if (report.excluded?.length)
    card.child(
      note(
        "Excluded · " +
          report.excluded.map((x) => x.id + " (" + x.reason + ")").join(", "),
      ),
    );
  if (report.decisions.length)
    card.child(
      note("Task   /   Owner outcome   /   Score   /   Baseline → Candidate"),
    );
  for (const d of report.decisions) {
    const decision = (x) => (x ? "Recommend" : "Hold");
    card.child(
      row()
        .child(
          example
            ? text(d.id)
            : button("case-" + d.runId, d.runId, (cx) =>
                v.navigate(cx, "Improve", d.runId),
              ),
        )
        .child(note(d.outcome + " · " + d.value))
        .child(
          text(
            decision(d.before) + " → " + decision(d.after),
            d.before === d.after
              ? theme().muted
              : d.outcome === "good"
                ? theme().blocked
                : theme().done,
          ),
        ),
    );
  }
  body.child(card);
}

function discoveryLinks(v, card, pattern, key) {
  const s = v.state;
  const expanded = s.discovery === key;
  card.child(
    button(
      "inspect-" + key,
      expanded ? "Hide discovery cases" : "Inspect discovery cases",
      (cx) => {
        s.discovery = expanded ? null : key;
        cx.notify();
      },
    ),
  );
  if (!expanded) return;
  for (const d of pattern.discovery) {
    const group = pattern.support.includes(d.id)
      ? "Supporting"
      : pattern.counterexamples.includes(d.id)
        ? "Counterexample"
        : "Other";
    card.child(
      row()
        .child(
          button("discovery-" + key + "-" + d.runId, d.runId, (cx) =>
            v.navigate(cx, "Improve", d.runId),
          ),
        )
        .child(
          note(
            [group, d.outcome, d.value, d.reason]
              .filter((x) => x !== "")
              .join(" · "),
          ),
        ),
    );
  }
  if (pattern.missing.length)
    card.child(note("Unknown labels · " + pattern.missing.join(", ")));
  if (pattern.unscored.length)
    card.child(note("Unavailable scores · " + pattern.unscored.join(", ")));
}

function revisionView(v, body, data, locked) {
  const active = section("LOCAL FACTORY   /   GENERATION " + data.generation)
    .child(heading("Active revision · " + short(data.activeRevision)))
    .child(note("Latest import · " + short(data.latestImport)))
    .child(
      note(
        "Approval and undo affect future runs in this checkout. Existing runs keep their revisions.",
      ),
    );
  if (data.undo)
    active.child(
      button(
        "undo-activation",
        "Undo to " + short(data.undo.previous),
        (cx) => v.submit(cx, data.undo),
        "danger",
        locked,
      ),
    );
  if (data.missingUndo)
    active.child(
      path("Undo unavailable. Restore revision " + data.missingUndo, v.narrow),
    );
  body.child(active);
  for (const item of data.history || []) {
    const title =
      item.kind === "undo"
        ? "Undone"
        : item.kind === "approve"
          ? "Approved"
          : "Rejected";
    const card = section(
      title.toUpperCase() + "   /   " + item.actor + "   ·   " + item.at,
    )
      .child(
        text(
          item.kind === "reject"
            ? item.reason
            : short(item.previous) +
                " → " +
                short(item.revision) +
                " · generation " +
                item.generation,
        ),
      )
      .child(
        note(
          "Proposal " +
            short(item.proposal) +
            (item.comparison ? " · Comparison " + short(item.comparison) : ""),
        ),
      );
    const f = item.followup;
    if (f) {
      const describe = (r) =>
        r.accepted +
        "/" +
        r.count +
        " accepted · " +
        r.failedChecks.length +
        " failed checks" +
        (r.falsePositives
          ? " · " +
            r.falsePositives.length +
            " false positives · " +
            r.goodHeld.length +
            " good changes held"
          : "");
      card
        .child(
          heading(
            label(f.status) +
              " · " +
              f.after.count +
              "/" +
              (f.window ?? f.minimum) +
              " tasks · minimum " +
              f.minimum,
          ),
        )
        .child(note(item.policy.taskType + " · " + item.policy.evaluator))
        .child(text("Prior · " + describe(f.before)))
        .child(text("After · " + describe(f.after)));
      for (const alert of f.alerts)
        card.child(
          text(
            alert.reason +
              " · limit " +
              alert.limit +
              " · " +
              alert.cases.join(", "),
            theme().blocked,
          ),
        );
    }
    body.child(card);
  }
}

function approvalButton(v, request, locked) {
  return button(
    "approve-" + request.comparison,
    "Approve for future runs",
    (cx) => v.submit(cx, request),
    "primary",
    locked,
  );
}

function benchmarkDecision(v, card, item, locked) {
  const { plan, id, decision, report } = item,
    s = v.state;
  const open = s.benchmark === id;
  card.child(
    button("open-" + id, open ? "Hide change" : "Review change", (cx) => {
      s.benchmark = open ? null : id;
      v.rejection.set_value("");
      cx.notify();
    }),
  );
  if (!open) return;
  const { limits, patch } = plan,
    rules = limits.protocol;
  card
    .child(
      path(
        "Base and undo target " +
          plan.baseline +
          "\nCandidate " +
          plan.candidate +
          "\nComparison " +
          item.digest,
        v.narrow,
      ),
    )
    .child(text(patch.path))
    .child(
      path("Before\n" + patch.before + "\nAfter\n" + patch.after, v.narrow),
    )
    .child(
      note(
        "Offline Node builder · " +
          plan.environment.node +
          " · " +
          limits.repetitions +
          " repeats · " +
          limits.timeoutMs +
          " ms per trial · $" +
          limits.costCeilingUsd +
          " model ceiling",
      ),
    )
    .child(
      note(
        "Live Codex performance and cost are unmeasured. Approval changes builder instructions for future deliveries.",
      ),
    )
    .child(
      text(
        rules
          ? "Minimum " +
              rules.minPairs +
              " pairs · gain " +
              rules.minGain * 100 +
              " percentage points · up to " +
              rules.maxLosses +
              " losses · zero check regressions"
          : "Exploratory only",
      ),
    );
  if (rules)
    card.child(
      note(
        "Follow up on the latest " +
          (rules.observationWindow ?? rules.minPairs) +
          " production tasks of type " +
          limits.taskFamily +
          ". Flag more than " +
          rules.maxLosses +
          " confirmed defects or any failed check.",
      ),
    );
  for (const task of plan.tasks)
    card.child(
      note(task.id + " · " + task.prompt + " · " + short(task.commit)),
    );
  if (decision)
    card.child(
      text(
        (decision.kind === "approve" ? "Approved" : "Rejected") +
          " by " +
          decision.actor +
          (decision.reason ? " · " + decision.reason : ""),
      ),
    );
  else if (report.state !== "running") {
    if (item.stale || !item.available)
      card.child(
        text(
          "The base changed or is unavailable. Run a new comparison on the active revision.",
          theme().blocked,
        ),
      );
    if (item.approval) card.child(approvalButton(v, item.approval, locked));
    card.child(field("Rejection reason", v.rejection)).child(
      button(
        "reject-" + id,
        "Reject change",
        (cx) => {
          const reason = v.rejection.value().trim();
          if (!reason) {
            s.notice = "Enter a rejection reason.";
            v.rejection.focus();
            cx.notify();
            return;
          }
          v.submit(cx, {
            command: "rejectBenchmark",
            experiment: id,
            proposal: item.planDigest,
            comparison: item.digest,
            reason,
          });
        },
        "danger",
        locked,
      ),
    );
  }
}

function factorySetup(v, body, data, locked) {
  const s = v.state,
    d = s.data,
    projectName = d.root.split("/").pop();
  const back = () =>
    button(
      "exit-setup",
      "← Setup options",
      (cx) => v.setup(cx, null),
      "",
      s.pending,
    );
  if (s.setup === "create" && v.starter) {
    const f = v.starter;
    body.child(row().child(back()).child(heading("Create factory")));
    body.child(
      section("LOCAL CONFIGURATION")
        .child(field("Factory name", f.name))
        .child(field("Codex model", f.model))
        .child(field("Maximum attempts per delivery", f.attempts))
        .child(field("Shadow threshold · 0 to 10", f.threshold))
        .child(
          note(
            "The threshold controls recommendations. You decide whether to accept each patch.",
          ),
        ),
    );
    body.child(
      section("BLUEPRINT")
        .child(heading("Scope → Build → Review → Owner"))
        .child(
          text(
            "For Node projects with self-contained tests. Each patch gets a regression test and an independent review.",
          ),
        )
        .child(
          note(
            "Editable files are saved in private Factory storage. No files change in " +
              projectName +
              " and no model runs during setup.",
          ),
        )
        .child(
          button(
            "create-and-review",
            "Create and review",
            (cx) => v.createFactory(cx),
            "primary",
            locked,
          ),
        ),
    );
    return;
  }
  if (s.setup === "demo") {
    const scenario = s.scenario || 0,
      report = data.examples[scenario];
    const card = section("DEMO   /   SYNTHETIC EVIDENCE")
      .child(heading("Should we raise the threshold from 8.8 to 9.1?"))
      .child(
        text(
          "Nine patches were recommended. The owner found two defects. See how the same rule performs when the scores belong to different patches.",
        ),
      )
      .child(
        note(
          "This demo uses sample data only. It cannot start a run or change your factory.",
        ),
      );
    const choices = row();
    for (const [index, title] of [
      "Defects score lower",
      "Good patches score lower",
    ].entries()) {
      choices.child(
        button(
          "scenario-" + index,
          title,
          (cx) => {
            s.scenario = index;
            cx.notify();
          },
          index === scenario ? "selected" : "",
        ),
      );
    }
    card
      .child(choices)
      .child(
        text(
          scenario === 0
            ? "The higher threshold catches both defects. Nine cases fall short of the required 20."
            : "Both defects still pass. Holding two good patches breaks the regression limit.",
          scenario === 0 ? theme().foreground : theme().blocked,
        ),
      );
    body.child(row().child(back()).child(heading("Try demo"))).child(card);
    replayView(v, body, report, true);
    body.child(
      button("demo-done", "Return to setup", (cx) => v.setup(cx, null)),
    );
    return;
  }
  const saved = d.revisions.length;
  body
    .child(heading("Set up a factory for " + projectName))
    .child(
      note(
        "Review the blueprint and bind a revision to enable New run. Setup leaves your checkout untouched.",
      ),
    );
  if (saved) {
    body.child(
      section("READY FOR REVIEW")
        .child(heading(d.graph?.name || "Saved factory"))
        .child(
          note(
            saved +
              " saved revision" +
              (saved === 1 ? "" : "s") +
              " · Choose a revision in Blueprint to enable New run.",
          ),
        )
        .child(
          button(
            "review-saved",
            "Review in Blueprint",
            (cx) => v.navigate(cx, "Blueprint", null, d.graph?.revision),
            "primary",
            locked,
          ),
        ),
    );
  }
  const options = [
    [
      "create",
      "Create factory",
      "NODE PROJECT",
      "Choose a model, attempt limit and shadow threshold for a local factory with owner review.",
      (cx) => v.setup(cx, "create"),
    ],
    [
      "import",
      "Import existing factory",
      "EXISTING BLUEPRINT",
      "Choose a folder containing factory.yaml to validate and review its configuration.",
      (cx) => v.chooseFactory(cx),
    ],
    [
      "demo",
      "Try demo",
      "SAMPLE DATA",
      "See how a higher threshold affects two sets of sample reviews. No Codex sign-in required.",
      (cx) => v.setup(cx, "demo"),
    ],
  ];
  for (const [key, title, summary, description, open] of options) {
    body.child(
      section(summary)
        .child(text(description))
        .child(
          button(
            "setup-" + key,
            title,
            open,
            !saved && key === "create" ? "primary" : "",
            key === "demo" ? s.pending : locked,
          ),
        ),
    );
  }
}

function improveView(v, body) {
  const s = v.state,
    data = s.data.improve;
  if (!data) return body.child(note("Loading improvement evidence…"));
  const locked = !controls(v) || s.loading;
  const choose = (id, cx) => {
    s.proposal = id;
    s.comparison = null;
    s.discovery = null;
    v.rejection.set_value("");
    cx.notify();
  };
  const selected = data.proposals.find(
    (item) => item.draft.digest === s.proposal,
  );
  const unbound = !s.data.activeRevision;
  if (unbound) {
    factorySetup(v, body, data, locked);
    if (s.setup || !data.benchmarks?.length) return;
    body.child(heading("Saved benchmarks"));
  } else if (!selected) revisionView(v, body, data, locked);
  if (!unbound)
    body
      .child(heading("Shadow threshold"))
      .child(note("Compare recommendations from reviewed production tasks."));
  if (selected) {
    const { draft: d, rejection, comparisons } = selected;
    const card = section("PROPOSAL   /   " + short(d.digest));
    card
      .child(
        button(
          "back-improve",
          "← Investigations",
          (cx) => choose(null, cx),
          "",
          s.pending,
        ),
      )
      .child(heading(d.title))
      .child(text(d.diagnosis))
      .child(path(d.patch, v.narrow))
      .child(note(d.expectedEffect))
      .child(note(d.costRisk))
      .child(
        path(
          "Base and undo target " + d.revision + "\nCandidate " + d.candidate,
          v.narrow,
        ),
      );
    const rules = d.protocol;
    card.child(
      text(
        rules
          ? `Minimum ${rules.minPairs} pairs · ${rules.minReduction} fewer false positives · up to ${rules.maxExtraHolds} new good holds · no check regressions · ${rules.timeoutMs} ms · $${rules.costCeilingUsd} ceiling`
          : "Exploratory only. No project protocol was selected.",
      ),
    );
    if (rules)
      card.child(
        note(
          "Follow up on the latest " +
            (rules.observationWindow ?? rules.minPairs) +
            " production tasks of type " +
            d.taskType +
            ". Flag extra good holds above the limit or any failed check.",
        ),
      );
    discoveryLinks(v, card, d, d.digest);
    if (selected.decision?.kind === "approve")
      card.child(
        text(
          "Approved by " +
            selected.decision.actor +
            " · generation " +
            selected.decision.generation,
        ),
      );
    else if (rejection)
      card.child(
        text(
          "Rejected by " + rejection.actor + " · " + rejection.reason,
          theme().blocked,
        ),
      );
    else {
      if (selected.stale || !selected.available)
        card.child(
          text("Base changed or evidence is unavailable.", theme().blocked),
        );
      card
        .child(
          note(
            "Replay uses only later tasks. The first comparison may have no pairs yet.",
          ),
        )
        .child(
          button(
            "compare",
            "Compare held-out cases",
            (cx) => v.submit(cx, { command: "compare", proposal: d.digest }),
            "primary",
            locked || selected.stale || !selected.available,
          ),
        )
        .child(field("Rejection reason", v.rejection))
        .child(
          button(
            "reject",
            "Reject proposal",
            (cx) => {
              const reason = v.rejection.value().trim();
              if (!reason) {
                s.notice = "Enter a rejection reason.";
                v.rejection.focus();
                cx.notify();
                return;
              }
              v.submit(cx, { command: "reject", proposal: d.digest, reason });
            },
            "danger",
            locked,
          ),
        );
    }
    body.child(card);
    const report =
      comparisons.find((c) => c.digest === s.comparison) ||
      comparisons[comparisons.length - 1];
    if (report) {
      const history = row();
      comparisons.forEach((c, i) =>
        history.child(
          button(
            "history-" + c.digest,
            "Replay " + (i + 1) + " · " + c.pairs + " pairs",
            (cx) => {
              s.comparison = c.digest;
              cx.notify();
            },
            report === c ? "selected" : "",
          ),
        ),
      );
      body.child(history).child(note(report.at + " · " + short(report.digest)));
      replayView(v, body, report);
      if (selected.approval?.comparison === report.digest)
        body.child(
          section("OWNER DECISION")
            .child(path("Comparison " + report.digest, v.narrow))
            .child(
              note(
                "Activate the reviewed threshold for future deliveries in this checkout.",
              ),
            )
            .child(approvalButton(v, selected.approval, locked)),
        );
    }
    return;
  }
  if (!unbound && data.issue) body.child(text(data.issue, theme().blocked));
  for (const experiment of data.benchmarks || []) {
    const { id, suite, report } = experiment;
    const card = section("OFFLINE BENCHMARK   /   " + suite)
      .child(heading(id + " · " + report.verdict))
      .child(
        text(
          `${report.pairs} pairs · ${report.wins} wins · ${report.losses} losses · ${report.ties} ties`,
        ),
      )
      .child(
        note(
          `${report.incomplete} incomplete · ${report.mixed} mixed · $${report.costUsd} model cost`,
        ),
      );
    if (report.pairs)
      card.child(
        text(
          "Hidden tests passed on " +
            Math.round(report.baselineRate * 100) +
            "% → " +
            Math.round(report.candidateRate * 100) +
            "% of paired tasks",
        ),
      );
    if (report.state === "budget") card.child(note("Trial budget exhausted."));
    for (const task of report.tasks) {
      const status = task.checkRegression ? " · check regression" : "";
      card.child(text(task.id + " · " + task.result + status));
    }
    if (report.state === "running")
      card.child(
        button(
          "cancel-benchmark-" + id,
          "Cancel benchmark",
          (cx) => v.submit(cx, { command: "cancelBenchmark", experiment: id }),
          "danger",
          locked,
        ),
      );
    if (experiment.plan) benchmarkDecision(v, card, experiment, locked);
    body.child(card);
  }
  if (unbound) return;
  if (data.proposals.length) {
    const log = section("PROPOSAL HISTORY");
    for (const item of data.proposals) {
      const reports = item.comparisons;
      const state =
        item.decision?.kind === "approve"
          ? "Approved"
          : item.rejection
            ? "Rejected"
            : item.stale
              ? "Stale"
              : reports[reports.length - 1]?.status || "Draft";
      log.child(
        row()
          .child(
            button(
              "proposal-" + item.draft.digest,
              short(item.draft.digest),
              (cx) => choose(item.draft.digest, cx),
            ),
          )
          .child(text(item.draft.title))
          .child(note(state)),
      );
    }
    body.child(log);
  }
  for (const hint of data.instructions || []) {
    body.child(
      section("BUILDER EXPERIMENT   /   " + hint.suite)
        .child(text(hint.instruction))
        .child(
          note(
            "Based on " +
              hint.support.length +
              " discovery cases. Test the edit on held-out cases before owner review.",
          ),
        )
        .child(
          path(
            "improve experiment " +
              hint.suite.slice(0, 25) +
              "-" +
              hint.source.slice(0, 10) +
              " " +
              hint.suite +
              " " +
              hint.source,
            v.narrow,
          ),
        ),
    );
  }
  const suggestions = data.patterns.filter((p) => !p.suppressed && !p.open);
  if (!suggestions.length)
    body.child(
      section("DISCOVERY")
        .child(text("No new suggestions"))
        .child(
          note(
            "One false positive opens a manual investigation. Ten distinct failures with the same reason in the last 100 eligible tasks flag a pattern.",
          ),
        ),
    );
  for (const p of suggestions) {
    const card = section(
      (p.automatic ? "REPEATED FAILURE" : "MANUAL INVESTIGATION") +
        "   /   " +
        p.taskType,
    );
    card
      .child(heading(p.reason))
      .child(
        text(
          `${p.support.length} of ${p.population} tasks · ${Math.round(p.affectedFraction * 100)}% affected`,
        ),
      )
      .child(
        note(
          `${p.falsePositives.length} false positives · ${p.counterexamples.length} counterexamples · ${p.missing.length} unknown labels · ${p.unscored.length} unavailable scores`,
        ),
      );
    if (p.priorReason)
      card.child(text("Previously rejected · " + p.priorReason));
    discoveryLinks(v, card, p, p.patternId);
    const submit = (cx, protocol) =>
      v.submit(cx, { command: "draft", pattern: p.patternId, protocol });
    card
      .child(
        note(
          "Draft a threshold increase of up to 0.3. The example protocol requires 20 pairs, two fewer false positives, zero extra good holds and zero check regressions. One replay, $0, five seconds.",
        ),
      )
      .child(
        row()
          .child(
            button(
              "explore-" + p.patternId,
              "Draft exploratory",
              (cx) => submit(cx, null),
              "",
              locked,
            ),
          )
          .child(
            button(
              "protocol-" + p.patternId,
              "Use example protocol",
              (cx) => submit(cx, data.illustration),
              "",
              locked,
            ),
          ),
      );
    body.child(card);
  }
  body.child(
    button(
      "examples",
      s.examples ? "Hide examples" : "Show two synthetic replays",
      (cx) => {
        s.examples = !s.examples;
        cx.notify();
      },
    ),
  );
  if (s.examples)
    for (const example of data.examples) replayView(v, body, example, true);
}

function projectList(v, body) {
  const s = v.state,
    d = s.data,
    dir = d.directory;
  if (!dir) return body.child(note("Loading projects…"));
  const locked = !controls(v) || s.loading;
  body
    .child(heading("Local projects"))
    .child(
      note(
        d.machine +
          " · " +
          dir.used +
          " of " +
          dir.limit +
          " delivery slots in use. Enable counts separately in each project.",
      ),
    );
  for (const group of dir.shared || [])
    body.child(
      section("SHARED REVIEW PATTERN")
        .child(
          text(
            group.category +
              " · " +
              group.support.length +
              " projects with at least ten defects each",
          ),
        )
        .child(
          note(
            "Investigate and approve changes independently in each project.",
          ),
        ),
    );
  for (const entry of dir.projects) {
    const current = entry.projectId === d.projectId;
    const card = section(
      current
        ? "CURRENT PROJECT"
        : entry.available
          ? "LOCAL PROJECT"
          : "CHECKOUT UNAVAILABLE",
    )
      .child(path(entry.root, v.narrow))
      .child(
        note(
          short(entry.revision) +
            (entry.counts
              ? " · " +
                entry.runs +
                " deliveries · " +
                entry.attention +
                " need attention"
              : " · Counts private"),
        ),
      );
    if (current)
      card.child(
        button(
          "project-counts",
          entry.counts ? "Hide counts" : "Show counts in Projects",
          (cx) =>
            v.submit(cx, {
              command: "counts",
              value: entry.counts ? "off" : "on",
            }),
          "",
          locked,
        ),
      );
    else if (entry.available)
      card.child(
        button(
          "project-" + entry.projectId,
          "Open project",
          (cx) => v.switchProject(cx, entry),
          "",
          locked,
        ),
      );
    else if (entry.canRebind && !d.revisions.length)
      card.child(
        button(
          "move-" + entry.projectId,
          "Rebind history to this checkout",
          (cx) => v.submit(cx, { command: "rebind", value: entry.projectId }),
          "primary",
          locked,
        ),
      );
    body.child(card);
  }

  for (const schedule of dir.schedules || []) {
    const spec = schedule.spec;
    const card = section(
      "DAILY   /   " + (schedule.enabled ? "ENABLED" : "PAUSED"),
    )
      .child(heading(schedule.id + " · " + spec.time + " " + spec.zone))
      .child(text(spec.task?.task || "Benchmark · " + spec.suite))
      .child(
        note(
          spec.adapter + " · " + short(spec.revision) + " · Next times in UTC",
        ),
      )
      .child(note(schedule.next.slice(0, 3).join("   ·   ")));
    if (spec.task)
      card.child(
        note(spec.task.seconds + "s per stage · " + spec.task.files.join(", ")),
      );
    if (spec.adapter === "codex")
      card.child(note("Enabled runs can incur model charges."));
    for (const event of schedule.recent) {
      card.child(
        note(event.utc + " UTC · " + event.status + " " + event.detail),
      );
      if (event.runId && event.status === "submitted")
        card.child(
          button("scheduled-" + event.runId, "Open run", (cx) =>
            v.navigate(cx, "Runs", event.runId),
          ),
        );
    }
    card.child(
      button(
        "toggle-" + schedule.id,
        schedule.enabled ? "Pause and clear pending" : "Enable daily schedule",
        (cx) =>
          v.submit(cx, {
            command: "schedule",
            key: schedule.id,
            operation: schedule.enabled ? "pause" : "enable",
            spec: null,
            revision: d.activeRevision,
            generation: d.generation,
          }),
        "",
        locked,
      ),
    );
    body.child(card);
  }
  for (const destination of dir.destinations || []) {
    const info = destination.snapshot;
    const card = section("REMOTE   /   CACHED · READ ONLY")
      .child(heading(destination.name + " · " + info.machine))
      .child(
        note(info.at + " · Refresh with remote status " + destination.name),
      );
    for (const run of info.runs.slice(0, 10))
      card.child(
        text(
          run.runId +
            " · " +
            run.state +
            (run.terminal ? " · " + run.terminal : ""),
        ),
      );
    body.child(card);
  }
}
