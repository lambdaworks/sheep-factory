import { theme, run, terminals } from "herdr";
import { label, terminalFor, elapsed } from "../model.js";
import {
  stack,
  row,
  text,
  literalText,
  note,
  heading,
  section,
  button,
  field,
  badge,
  path,
  controls,
} from "./shared.js";

import { diffText } from "./diff.js";
import { patch } from "./patch.js";
import { acceptanceBlocker, canDecide, checkSummary } from "./run-model.js";

function timeline(v, body, r) {
  const available = terminals();
  const meta = section("RUN DETAILS")
    .child(
      text(r.runId + "  ·  " + r.adapter + "  ·  " + (r.taskType || "Bug fix")),
    )
    .child(path("Base " + r.base + "\nRevision " + r.revision, v.narrow));
  if (r.candidate)
    meta.child(path("Candidate " + r.candidate.digest, v.narrow));
  if (r.gate) meta.child(path("Evidence " + r.gate.evidenceDigest, v.narrow));
  body.child(meta);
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
function history(v, body, r) {
  const s = v.state,
    t = theme();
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
        if (s.expanded === g.gateId) {
          card.child(diffText("prior-" + g.gateId, item.candidate.diff));
          card.child(
            path(
              [
                ...(item.regression ? [item.regression.log] : []),
                item.check.log,
                item.review.summary,
                ...item.review.findings.map((f) => f.evidence),
              ].join("\n"),
              v.narrow,
            ),
          );
        }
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
}

function progress(body, r, results) {
  const t = theme();
  const reports = (beforeBuild) =>
    (r.reports ?? [])
      .filter((item) => item.beforeBuild === beforeBuild)
      .map((item) => ["analysis-" + item.index, item.name, true]);
  const stages = [
    ["scope", "Scope", r.scope],
    ...reports(true),
    ...(r.stage === "analysis" && !r.candidate
      ? [["analysis", r.analysisName || "Analysis", false]]
      : []),
    ["build", "Build", r.candidate],
    ...(r.regression || r.stage === "regression"
      ? [["regression", "Base comparison", r.regression]]
      : []),
    ["check", "Tests", r.check],
    ...reports(false),
    ...(r.stage === "analysis" && r.candidate
      ? [["analysis", r.analysisName || "Analysis", false]]
      : []),
    ["review", "Review", r.review],
  ];
  const steps = row();
  for (const [stage, title, complete] of stages) {
    const current = stage === r.stage && !complete;
    const failed = results.some(
      (item) => item.key === stage && item.ok === false,
    );
    const neutral = results.some(
      (item) => item.key === stage && item.ok === null,
    );
    steps.child(
      text(
        (neutral
          ? "– "
          : failed
            ? "✕ "
            : complete
              ? "✓ "
              : current
                ? "● "
                : "") + title,
        failed
          ? t.blocked
          : current
            ? t.accent
            : complete
              ? t.foreground
              : t.muted,
        12,
      )
        .font_semibold()
        .px(7)
        .py(4)
        .bg(current ? t.selected : t.background)
        .rounded(5),
    );
  }
  const card = section("PROGRESS").child(steps);
  const last = r.events.at(-1);
  if (last)
    card.child(
      note(label(last.event) + "  ·  " + last.occurred.slice(11, 19) + " UTC"),
    );
  if (r.terminal && ["running", "inspection", "canceling"].includes(r.state)) {
    const event = r.terminal;
    if (terminalFor(event, terminals()))
      card.child(
        row().child(
          button("live-terminal", "View live · " + event.terminal, () => {
            if (terminalFor(event, terminals()))
              run("terminal.peek", { terminal: event.terminal });
          }),
        ),
      );
    else
      card.child(
        note("Live terminal unavailable. Recorded events are in Timeline."),
      );
  }
  body.child(card);
}

function checks(v, body, r) {
  const t = theme();
  if (r.review) {
    const card = section("INDEPENDENT REVIEW").child(text(r.review.summary));
    for (const f of r.review.findings)
      card.child(
        text(
          label(f.severity) + "  ·  " + f.evidence,
          f.severity === "blocking" ? t.blocked : t.foreground,
        ),
      );
    body.child(card);
  }
  for (const report of r.reports ?? [])
    body.child(
      section(report.name.toUpperCase() + " · READ ONLY").child(
        text(report.summary),
      ),
    );
  for (const { key, title, ok } of checkSummary(r)) {
    if (key === "review") continue;
    const check = r[key];
    const card = section(
      key === "check" ? "CANDIDATE SUITE" : "REGRESSION ON BASE",
    )
      .child(text(title, ok === null ? t.muted : ok ? t.done : t.blocked))
      .child(
        note(
          [
            "Exit " + check.exit,
            check.durationMs != null ? check.durationMs + " ms" : null,
            check.nodeVersion,
          ]
            .filter(Boolean)
            .join("  ·  "),
        ),
      );
    if (check.argv?.length) card.child(path(check.argv.join(" "), v.narrow));
    if (check.log)
      card.child(literalText("log-" + v.run.key + "-" + key, check.log));
    else card.child(note("No output recorded."));
    body.child(card);
  }
  if (canDecide(r, "accept") && !v.run.action)
    body.child(
      row().child(
        button(
          "accept-note",
          "Add acceptance note",
          (cx) => v.beginDecision(cx, r, "accept"),
          "",
          !controls(v),
        ),
      ),
    );
}

export function detail(v, body, r) {
  const s = v.state,
    t = theme(),
    view = v.run;
  const summary = s.data.runs.find((item) => item.runId === r.runId);
  const meta = row()
    .child(
      button(
        "back",
        "← " +
          (view.action
            ? "Review"
            : s.proposal
              ? "Proposal"
              : s.page === "Runs"
                ? "All runs"
                : s.page),
        (cx) => v.back(cx),
        "",
        s.pending,
      ),
    )
    .child(badge(r.state))
    .child(
      note(
        "Attempt " +
          r.attempt +
          " of " +
          r.limit +
          "  ·  " +
          r.adapter +
          (summary ? "  ·  " + elapsed(summary, s.data.refreshed) : ""),
      ),
    );
  body
    .child(meta)
    .child(
      stack()
        .gap(5)
        .child(heading(r.task.task))
        .child(text(r.task.acceptance, t.muted)),
    );
  if (r.reason || r.issue) body.child(text(r.issue || r.reason, t.blocked));
  if (r.state === "exhausted")
    body.child(
      text(
        "No attempts remain. Discard this delivery to free the project.",
        t.blocked,
      ),
    );
  if (r.branch)
    body.child(
      section(r.state === "accepted" ? "RETAINED BRANCH" : "PENDING BRANCH")
        .child(path(r.branch, v.narrow))
        .child(
          note(
            r.state === "accepted"
              ? "Saved locally. Your checkout and remote branches are unchanged."
              : "Finishing local acceptance…",
          ),
        ),
    );
  const results = checkSummary(r);
  if (
    ["running", "inspection", "canceling", "failed", "canceled"].includes(
      r.state,
    )
  )
    progress(body, r, results);
  if (results.length) {
    const status = row();
    for (const result of results)
      status.child(
        text(
          (result.ok === null ? "– " : result.ok ? "✓ " : "✕ ") + result.title,
          result.ok === null ? t.muted : result.ok ? t.ansi2 : t.blocked,
          12,
        ).font_semibold(),
      );
    body.child(status);
  }
  if (view.tab !== "checks")
    for (const finding of r.review?.findings || [])
      if (finding.severity === "blocking")
        body.child(text("Blocking  ·  " + finding.evidence, t.blocked));
  const tabs = row();
  const options = [];
  if (r.candidate)
    options.push([
      "patch",
      view.files.length
        ? "Patch  ·  " +
          view.files.length +
          (view.files.length === 1 ? " file" : " files")
        : "Patch",
    ]);
  if (results.length) options.push(["checks", "Checks & review"]);
  if (
    r.quality?.gates.some((g) => g.action) ||
    r.quality?.taskScore ||
    r.quality?.corrections.length
  )
    options.push(["history", "Decisions"]);
  options.push(["timeline", "Timeline & details"]);
  const current = options.some(([key]) => key === view.tab)
    ? view.tab
    : options[0][0];
  for (const [key, title] of options)
    tabs.child(
      button(
        "run-tab-" + key,
        title,
        (cx) => {
          view.tab = key;
          cx.notify();
        },
        key === current ? "selected" : "link",
        key === "history" && !!view.action,
      ),
    );
  body.child(tabs);
  if (current === "patch") patch(v, body, r);
  else if (current === "checks") checks(v, body, r);
  else if (current === "history") history(v, body, r);
  else timeline(v, body, r);
}

function reasonForm(v, bar, r) {
  const t = theme(),
    action = v.run.action;
  const negative = action !== "accept";
  const last = r.attempt >= r.limit;
  const title =
    action === "discard"
      ? "Discard this delivery"
      : action === "accept"
        ? "Accept locally"
        : last
          ? "Mark exhausted"
          : "Request rework";
  const reason = v.reason.value().trim();
  const valid = (!negative || !!reason) && reason.length <= 8192;
  const choices = row().child(text(title).font_semibold());
  if (negative)
    for (const [id, name] of [
      ["defect", "Confirmed defect"],
      ["scope", "Scope change"],
      ["other", "Other"],
    ]) {
      choices.child(
        button(
          "reason-" + id,
          name,
          (cx) => {
            v.reasonKind = id;
            cx.notify();
          },
          v.reasonKind === id ? "selected" : "tab",
          v.state.pending,
        ),
      );
    }
  bar.child(choices);
  const question =
    action === "rework"
      ? last
        ? "No retries remain. Why should this attempt be marked exhausted?"
        : "What should the next attempt change?"
      : negative
        ? "Why should this delivery be discarded?"
        : "Optional note for the review history";
  bar.child(field(question, v.reason, true));
  bar.child(
    row()
      .justify_between()
      .child(
        reason.length > 8192
          ? text("Limit the reason to 8,192 characters.", t.blocked)
          : note(
              "Attempt " +
                r.attempt +
                (negative ? "  ·  Reason required" : "  ·  Local branch only"),
            ),
      )
      .child(
        row()
          .child(
            button(
              "cancel-reason",
              "Back to review",
              (cx) => v.dismissDecision(cx),
              "",
              v.state.pending,
            ),
          )
          .child(
            button(
              "confirm-" + action,
              action === "discard" ? "Confirm discard" : title,
              (cx) => v.decide(cx, r, action),
              action === "discard" ? "danger" : "primary",
              !controls(v) || !canDecide(r, action) || !valid,
            ),
          ),
      ),
  );
}

export function runActions(v, r) {
  const t = theme(),
    s = v.state;
  const bar = stack().bg(t.chrome).px(15).py(10);
  if (v.run.action) {
    reasonForm(v, bar, r);
    return bar;
  }
  const ops = row();
  const locked = !controls(v);
  let blocker = null;
  let status = s.pending ? "Saving…" : !s.online ? "Offline" : "";
  if (["await_owner", "exhausted"].includes(r.state)) {
    if (v.run.tab === "history") {
      status = "Review history";
      ops.child(
        button("current-review", "Return to current patch", (cx) => {
          v.run.tab = "patch";
          cx.notify();
        }),
      );
    } else {
      if (!locked) {
        if (r.state === "exhausted") status = "Attempt limit reached";
        else if (canDecide(r, "accept"))
          status = "Attempt " + r.attempt + "  ·  Local branch only";
        else {
          blocker = acceptanceBlocker(r);
          status = blocker || "Acceptance blocked";
        }
      }
      ops.child(
        button(
          "discard",
          "Discard",
          (cx) => v.beginDecision(cx, r, "discard"),
          "danger",
          locked || !canDecide(r, "discard"),
        ),
      );
      if (r.state === "await_owner") {
        ops.child(
          button(
            "rework",
            r.attempt >= r.limit ? "Mark exhausted" : "Request rework",
            (cx) => v.beginDecision(cx, r, "rework"),
            "",
            locked || !canDecide(r, "rework"),
          ),
        );
        ops.child(
          button(
            "accept",
            "Accept locally",
            (cx) => v.decide(cx, r, "accept"),
            "primary",
            locked || !canDecide(r, "accept"),
          ),
        );
      }
    }
  } else {
    for (const [command, title, states] of [
      ["resume", "Resume", ["inspection", "running", "canceling", "accepting"]],
      ["cancel", "Cancel delivery", ["running", "inspection"]],
    ])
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
            locked,
          ),
        );
  }
  if (
    !status &&
    !["inspection", "running", "canceling", "accepting"].includes(r.state)
  )
    return bar;
  const message =
    blocker && !r.issue && v.run.tab !== "checks"
      ? button(
          "show-failed-check",
          status + "  →",
          (cx) => {
            v.run.tab = "checks";
            cx.notify();
          },
          "danger",
        )
      : note(status);
  return bar.child(row().justify_between().child(message).child(ops));
}
