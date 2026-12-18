import { modelField } from "./model-picker.js";
import { starterIssue } from "../model.js";
import { theme } from "herdr";
import {
  stack,
  row,
  text,
  note,
  heading,
  section,
  button,
  field,
} from "./shared.js";
import { title, label, icon, action, rule, link } from "./workflow-ui.js";
import { replayView } from "./replay.js";

export function centered(body, card) {
  body
    .child(stack().flex_1())
    .child(row().justify_center().flex_none().child(card.max_w(556).flex_1()))
    .child(stack().flex_1());
}

export function basics(v, body, locked) {
  const s = v.state,
    editor = s.editing ? v.factoryEdit.visual : null;
  const f = editor?.inputs ?? v.starter;
  if (!f) return body.child(note("Loading project…"));
  const issue = editor ? null : starterIssue(f);
  const card = stack().gap(16);
  const pair = () => (v.narrow ? stack().gap(12) : row().items_start().gap(16));
  const model = modelField(
    v,
    "Default model & thinking",
    f.model,
    { model: f.model.value().trim(), reasoning: f.reasoning.value() },
    { reasoning: f.reasoning, starter: !editor, width: 222 },
  );
  card
    .child(
      stack()
        .gap(5)
        .child(title("Set up your factory", 28))
        .child(
          text(
            "This factory runs Node.js tests. You can edit the workflow in the next step.",
            theme().muted,
            15,
          ),
        ),
    )
    .child(
      pair()
        .mt(7)
        .child(field("Factory name", f.name, false, 40).flex_1())
        .child(v.narrow ? model : model.w(222)),
    )
    .child(
      row()
        .child(
          link(
            "setup-advanced",
            (s.moreSetup ? "⌄   " : "›   ") + "Advanced settings",
            (cx) => {
              s.moreSetup = !s.moreSetup;
              cx.notify();
            },
            null,
            locked,
            theme().foreground,
          ),
        )
        .child(
          label(
            s.moreSetup
              ? ""
              : "·   " +
                  f.attempts.value() +
                  " attempts per task   ·   " +
                  (f.threshold.value()
                    ? "Threshold " + f.threshold.value()
                    : "Scoring off"),
          ),
        ),
    );
  if (s.moreSetup)
    card
      .child(
        pair()
          .child(field("Maximum attempts", f.attempts, false, 40).flex_1())
          .child(
            field("Shadow threshold  ·  0–10", f.threshold, false, 40).flex_1(),
          ),
      )
      .child(
        label(
          "The threshold affects recommendations. You still decide which changes to apply.",
        ),
      );
  if (issue) card.child(text(issue, theme().blocked));
  const alternatives = row().gap(18);
  if (!editor) {
    alternatives
      .child(
        link(
          "setup-import",
          "Import factory…",
          (cx) => v.chooseFactory(cx),
          "folder",
          locked,
          theme().muted,
        ),
      )
      .child(
        link(
          "setup-demo",
          "▷  Try demo",
          (cx) => v.setup(cx, "demo"),
          null,
          s.pending,
          theme().muted,
        ),
      );
  } else {
    alternatives
      .child(
        link(
          "setup-saved",
          "Saved revisions",
          (cx) => v.navigate(cx, "Revisions"),
          null,
          locked,
        ),
      )
      .child(
        link(
          "setup-options",
          "More options",
          (cx) => v.navigate(cx, "Setup"),
          null,
          locked,
        ),
      );
  }
  card
    .child(
      row()
        .mt(s.moreSetup ? 6 : 42)
        .child(icon("lock"))
        .child(
          label("Setup is local. No model calls or project file changes."),
        ),
    )
    .child(rule())
    .child(
      row()
        .justify_between()
        .child(alternatives)
        .child(
          action(
            "create-and-review",
            "Edit workflow   →",
            (cx) => {
              if (!editor) return v.createFactory(cx);
              editor.pane = null;
              s.modelPicker = null;
              cx.notify();
            },
            locked || !!issue,
          ).w(166),
        ),
    );
  if (!editor && s.data.revisions.length)
    card.child(
      link(
        "review-saved",
        "Resume saved workflow",
        (cx) => v.navigate(cx, "Blueprint", null, s.data.graph?.revision),
        null,
        locked,
      ),
    );
  centered(body, card);
}

export function ready(v, body) {
  const s = v.state;
  centered(
    body,
    stack()
      .gap(16)
      .child(
        text("✓", theme().ansi2, 21)
          .w(48)
          .h(48)
          .flex()
          .items_center()
          .justify_center()
          .bg(theme().ansi2.slice(0, 7) + "22")
          .rounded(12),
      )
      .child(title("Ready for your first run", 28))
      .child(
        text(
          "Describe one change for " +
            s.data.root.split("/").pop() +
            ". Codex will prepare a patch for you to review before anything is kept.",
          theme().muted,
          15,
        ),
      )
      .child(label("Work stays on a local branch. Nothing is pushed."))
      .child(rule())
      .child(
        row()
          .justify_between()
          .child(
            link(
              "edit-workflow",
              "Edit workflow",
              (cx) => v.navigate(cx, "Blueprint"),
              "visual",
              s.pending,
            ),
          )
          .child(
            action(
              "first-run",
              "+ New run",
              (cx) => v.navigate(cx, "New run"),
              s.pending || !s.online,
            ).w(166),
          ),
      ),
  );
}
export function factorySetup(v, body, data, locked) {
  const s = v.state;
  const back = () =>
    button(
      "exit-setup",
      "← Back to basics",
      (cx) => v.setup(cx, null),
      "",
      s.pending,
    );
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
  basics(v, body, locked);
}
