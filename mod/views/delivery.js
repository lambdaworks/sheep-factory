import { Editor } from "gpui-base";
import { theme, run, terminals } from "herdr";
import { label, terminalFor } from "../model.js";
import {
  short,
  row,
  text,
  note,
  heading,
  section,
  button,
  field,
  badge,
  path,
  controls,
} from "./shared.js";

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
export function detail(v, body, r) {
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
