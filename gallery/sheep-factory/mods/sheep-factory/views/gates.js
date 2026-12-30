import { artifactCard } from "./artifacts.js";
import { theme } from "herdr";
import { label } from "../model.js";
import {
  button,
  field,
  note,
  row,
  section,
  text,
  trackField,
  notice,
  short,
  markdown,
  stack,
  controls,
} from "./shared.js";
import { link, title } from "./workflow-ui.js";
import { workFooter } from "./work-ui.js";
import { reviewKey } from "./run-model.js";

export function gateFields(v, control, name = "", gate = {}) {
  const input = (value, hint) =>
    trackField(control(v, value ?? "", false, hint));
  return {
    name: input(name, "Approach"),
    when: input(gate.when, "Leave blank to always ask"),
    prompt: input(gate.prompt, "What should the owner decide?"),
    outputs: input(gate.outputs, "Describe the expected answer"),
  };
}
export function gateSettings(v, body, control, stage) {
  const order = stage.gateOrder ?? [];
  body.child(
    row()
      .justify_between()
      .child(
        row()
          .child(title("Decision gates", 14))
          .child(note(String(order.length))),
      )
      .child(
        link(
          "edit-gates",
          order.length ? "Edit gates" : "Add gate",
          (cx) => {
            v.factoryEdit.visual.preview = {
              kind: "gates",
              stage: stage.name,
              rows: order.length
                ? order.map((name) =>
                    gateFields(v, control, name, stage.gates[name]),
                  )
                : [gateFields(v, control)],
            };
            cx.notify();
          },
          null,
          v.state.pending,
        ).h(24),
      ),
  );
  for (const [j, name] of order.entries())
    body.child(
      note(
        j + 1 + "   " + name + "  ·  " + (stage.gates[name].when || "Always"),
      ),
    );
}
export function gateChange(p) {
  return {
    kind: "gates",
    stage: p.stage,
    gates: p.rows.map((r) => ({
      name: r.name.value().trim(),
      prompt: r.prompt.value().trim(),
      outputs: r.outputs.value().trim(),
      ...(r.when.value().trim() ? { when: r.when.value().trim() } : {}),
    })),
  };
}
export function gateEditor(v, body, control, showPane) {
  const e = v.factoryEdit.visual,
    p = e.preview,
    locked = v.state.pending;
  const change = gateChange(p);
  const invalid = change.gates.some(
    (g, i, a) =>
      !g.name ||
      g.name === "disposition" ||
      !g.prompt ||
      !g.outputs ||
      a.findIndex((other) => other.name === g.name) !== i,
  );
  body
    .child(
      row()
        .justify_between()
        .child(title(p.stage + "  ·  Decision gates", 18))
        .child(
          button(
            "add-gate",
            "Add gate",
            (cx) => {
              p.rows.push(gateFields(v, control));
              cx.notify();
            },
            "",
            locked,
          ),
        ),
    )
    .child(
      note(
        "Gates run in order after the stage finishes. Leave When blank to always ask. The final patch decision stays separate.",
      ),
    );
  for (const [i, g] of p.rows.entries()) {
    const move = (delta) => (cx) => {
      p.rows.splice(i + delta, 0, ...p.rows.splice(i, 1));
      cx.notify();
    };
    body.child(
      section("GATE " + (i + 1))
        .child(
          row()
            .child(
              button(
                "gate-up-" + i,
                "Move up",
                move(-1),
                "link",
                locked || i === 0,
              ),
            )
            .child(
              button(
                "gate-down-" + i,
                "Move down",
                move(1),
                "link",
                locked || i === p.rows.length - 1,
              ),
            )
            .child(
              button(
                "gate-remove-" + i,
                "Remove",
                (cx) => {
                  p.rows.splice(i, 1);
                  cx.notify();
                },
                "danger",
                locked,
              ),
            ),
        )
        .child(field("Gate name", g.name))
        .child(field("When", g.when))
        .child(field("Question for the owner", g.prompt))
        .child(field("Expected answer", g.outputs)),
    );
  }
  if (invalid)
    body.child(
      note(
        "Use a unique name, a question and an expected answer. The name disposition is reserved.",
      ),
    );
  body.child(
    row()
      .justify_end()
      .child(
        button(
          "cancel-gates",
          "Cancel",
          (cx) => showPane(v, cx, null),
          "link",
          locked,
        ),
      )
      .child(
        button(
          "apply-gates",
          "Apply gates",
          (cx) => v.factoryAction(cx, "workflow", gateChange(p)),
          "primary",
          locked || invalid,
        ),
      ),
  );
}

export function answers(body, r, visit) {
  const rows = (r.answers ?? []).filter(
    (a) => visit === undefined || a.visit === visit,
  );
  if (!rows.length) return;
  const list = section("GATE HISTORY");
  for (const a of rows) {
    list
      .child(
        note(
          [
            a.stage,
            a.name,
            "Attempt " + a.attempt,
            a.at.slice(11, 16) + " UTC",
          ].join("  ·  "),
        ),
      )
      .child(
        text(
          a.answer ? a.actor + "  ·  " + a.answer : "Skipped  ·  " + a.reason,
        ),
      );
    if (a.feedback) list.child(text(a.feedback));
  }
  body.child(list);
}
const docked = (v) => !v.narrow && (v.panelHeight ?? 700) >= 560;

function answerField(v, q) {
  const group = stack()
    .gap(7)
    .child(
      text(q.choices?.length ? "Choose one" : "Your answer").font_semibold(),
    )
    .child(note(q.outputs));
  if (q.choices?.length) {
    const choices = row();
    for (const [j, value] of q.choices.entries()) {
      const selected = v.run.choice === value;
      choices.child(
        button(
          "gate-choice-" + j,
          selected ? "✓ " + value : value,
          (cx) => {
            v.run.choice = value;
            cx.notify();
          },
          selected ? "selected" : "",
          !controls(v),
        )
          .h(32)
          .border_1()
          .border_color(selected ? theme().accent : theme().raised)
          .text_color(selected ? theme().accent : theme().foreground),
      );
    }
    group.child(choices).child(note("Feedback (optional)"));
  }
  return group.child(field("", v.reason, true, "auto"));
}

export function gateView(v, body, r) {
  const q = r.pendingGate;
  answers(body, r, q.visit);
  const context = [
    q.total > 1 && "Question " + (q.index + 1) + " of " + q.total,
    q.when && "Asked because: " + q.when,
  ].filter(Boolean);
  if (context.length) body.child(note(context.join("  ·  ")));
  body.child(title(q.prompt, 17));
  if (v.run.stale) {
    body
      .child(
        notice(
          "This question changed. Your previous answer was not submitted.",
          "warning",
        ),
      )
      .child(text(v.run.stale));
    return;
  }
  const report =
    r.gateEvidence ?? r.reports?.findLast((a) => a.name === q.stage)?.summary;
  const summary =
    report ?? r.review?.summary ?? r.summary ?? r.scope?.reproduction;
  const asked = (r.artifacts ?? []).filter((item) => item.asked);
  if (summary) {
    const worker = r.visits?.findLast(
      (visit) => visit.name === q.stage,
    )?.worker;
    const evidence = section(
      report
        ? label(q.stage) + (worker ? " from " + worker : "")
        : "Latest result",
    ).child(markdown("gate-evidence-" + q.gateId, summary));
    for (const item of asked) evidence.child(artifactCard(v, r, item, true));
    body.child(evidence);
  }
  if (!docked(v)) body.child(answerField(v, q));
}

export function gateDetails(body, q) {
  body.child(
    section("CURRENT QUESTION")
      .child(text(label(q.stage) + "  /  " + q.name))
      .child(
        note(
          "Attempt " +
            q.attempt +
            "  ·  Factory " +
            short(q.revision) +
            "  ·  Evidence " +
            short(q.evidenceDigest),
        ),
      ),
  );
}
export function gateActions(v, r) {
  const feedback = v.reason.value().trim();
  const choices = r.pendingGate.choices;
  const answer = choices?.length ? v.run.choice : feedback;
  const locked = !controls(v);
  if (v.run.stale)
    return workFooter(
      v,
      note("Earlier question closed"),
      button(
        "open-current-gate",
        "Open current question",
        (cx) => {
          v.run.stale = null;
          v.run.tab = "gate";
          cx.notify();
        },
        "primary",
        locked,
      ),
    );
  if (v.run.tab !== "gate")
    return workFooter(
      v,
      note("Waiting for your answer"),
      row()
        .child(
          button(
            "cancel",
            "Cancel run",
            (cx) =>
              v.submit(cx, {
                command: "cancel",
                runId: r.runId,
                expectedVersion: r.version,
              }),
            "danger",
            locked,
          ),
        )
        .child(
          button(
            "return-gate",
            "Return to question",
            (cx) => {
              v.run.tab = "gate";
              cx.notify();
            },
            "primary",
            locked,
          ),
        ),
    );
  const footer = workFooter(
    v,
    note(
      feedback.length > 8192
        ? "Limit your answer to 8,192 characters."
        : choices?.length && !answer
          ? "Choose an option to continue."
          : "The run continues after you answer.",
    ),
    row()
      .child(
        button(
          "later",
          "Later",
          (cx) => v.navigate(cx, "Work"),
          "link",
          locked,
        ),
      )
      .child(
        button(
          "answer-gate",
          "Submit answer",
          (cx) => {
            if (
              reviewKey(v.state.data?.detail) !== reviewKey(r) ||
              v.run.key !== reviewKey(r)
            )
              return;
            v.submit(cx, {
              command: "answer",
              runId: r.runId,
              expectedVersion: r.version,
              gate: r.pendingGate,
              answer,
              ...(choices?.length && feedback && { feedback }),
            });
          },
          "primary",
          locked || !answer || feedback.length > 8192 || v.run.tab !== "gate",
        ),
      ),
  );
  if (!docked(v)) return footer;
  const t = theme();
  return stack()
    .gap(0)
    .child(
      answerField(v, r.pendingGate)
        .px(22)
        .pt(12)
        .pb(14)
        .bg(t.background)
        .border_t_1()
        .border_color(t.border),
    )
    .child(footer);
}
