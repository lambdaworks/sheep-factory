import { modelField } from "./model-picker.js";
import { starterIssues, invalidAttempts } from "../model.js";
import { theme } from "herdr";
import {
  stack,
  row,
  text,
  note,
  projectMark,
  button,
  field,
  fieldError,
  visibleFieldError,
} from "./shared.js";
import {
  title,
  label,
  icon,
  action,
  rule,
  link,
  attemptsField,
} from "./workflow-ui.js";
import { status, tab } from "./work-ui.js";

export function centered(body, card, width = 556) {
  body
    .child(stack().flex_1())
    .child(row().justify_center().flex_none().child(card.max_w(width).flex_1()))
    .child(stack().flex_1());
}

export function basics(v, body, locked) {
  const s = v.state,
    editor = s.editing ? v.factoryEdit.visual : null;
  const f = editor?.inputs ?? v.starter;
  if (!f) return body.child(note("Loading project…"));
  const issues = editor ? {} : starterIssues(f);
  const invalid = invalidAttempts(f.attempts) || Object.keys(issues).length > 0;
  const card = stack().gap(16);
  const pair = () => (v.narrow ? stack().gap(12) : row().items_start().gap(16));
  const model = modelField(
    v,
    "Default model & thinking",
    f.model,
    { model: f.model.value().trim(), reasoning: f.reasoning.value() },
    {
      reasoning: f.reasoning,
      starter: !editor,
      width: 222,
      error: issues.model,
    },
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
        .child(
          field("Factory name", f.name, false, 40, {
            error: issues.name,
          }).flex_1(),
        )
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
          .child(attemptsField(f.attempts).flex_1())
          .child(
            field("Shadow threshold  ·  0–10", f.threshold, false, 40, {
              error: issues.threshold,
            }).flex_1(),
          ),
      )
      .child(
        label(
          "The threshold affects recommendations. You still decide which patches to keep.",
        ),
      );
  else {
    const hidden =
      visibleFieldError(
        f.attempts,
        invalidAttempts(f.attempts) &&
          "Check maximum attempts in Advanced settings.",
      ) || visibleFieldError(f.threshold, issues.threshold);
    if (hidden) card.child(fieldError(hidden));
  }
  const alternatives = row().gap(v.narrow ? 9 : 18);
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
      .child(stack().w(1).h(14).bg(theme().border))
      .child(
        link(
          "setup-demo",
          "Try demo",
          (cx) => v.setup(cx, "demo"),
          "play",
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
            locked || invalid,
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
      .child(projectMark(true))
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
      .child(
        row()
          .child(icon("branch"))
          .child(
            label("Work stays on a local branch. Nothing is pushed.").flex_1(),
          ),
      )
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
              theme().muted,
            ),
          )
          .child(
            action(
              "first-run",
              "+ New run",
              (cx) => v.navigate(cx, "New run"),
              s.pending || !s.online,
            ).w(156),
          ),
      ),
    514,
  );
}
function setupCard(heading, description) {
  return stack()
    .gap(16)
    .child(
      stack()
        .gap(6)
        .child(title(heading, 28))
        .child(text(description, theme().muted, 15)),
    );
}
function demo(v, reports) {
  const s = v.state,
    t = theme(),
    scenario = s.scenario || 0,
    report = reports[scenario];
  const card = setupCard(
    "Should we raise the threshold?",
    "Try two outcomes for the same nine recommendations. Two patches have defects.",
  );
  const choices = row().gap(4);
  for (const [i, name] of [
    "Defects score lower",
    "Good patches score lower",
  ].entries())
    choices.child(
      tab(
        "scenario-" + i,
        name,
        (cx) => {
          s.scenario = i;
          cx.notify();
        },
        i === scenario,
      ),
    );
  card
    .child(choices)
    .child(
      row()
        .justify_between()
        .child(text("Threshold").font_medium())
        .child(label("Defects recommended")),
    )
    .child(rule());
  for (const [key, metrics] of [
    ["before", report.baseline],
    ["after", report.candidate],
  ]) {
    const bars = row()
      .flex_1()
      .flex_nowrap()
      .gap(v.narrow ? 3 : 6);
    for (const d of report.decisions) {
      const held = !d[key],
        good = d.outcome === "good";
      bars.child(
        stack()
          .h(16)
          .flex_1()
          .rounded(3)
          .bg(held ? t.border : good ? t.ansi2 : t.ansi1)
          .tooltip(
            d.id +
              " · " +
              d.value +
              " · " +
              (good ? "Good patch" : "Defect") +
              (held ? " · Held" : " · Recommended"),
          ),
      );
    }
    card.child(
      row()
        .flex_nowrap()
        .child(text(metrics.threshold).font_family("Menlo").w(44))
        .child(bars)
        .child(
          row()
            .w(72)
            .justify_end()
            .child(
              text(
                metrics.falsePositives + " of " + metrics.recommendations,
                metrics.falsePositives ? t.ansi1 : t.ansi2,
              ),
            ),
        ),
    );
  }
  card
    .child(
      row()
        .gap(20)
        .child(status("Good patch", "done"))
        .child(status("Defect", "failed"))
        .child(status("Held", "neutral")),
    )
    .child(
      label(
        scenario === 0
          ? "At 9.1 both defects are held. Nine cases fall short of the example minimum of 20."
          : "At 9.1 both defects still pass. Holding two good patches breaks the regression limit.",
      ),
    )
    .child(rule().mt(v.narrow ? 6 : 58))
    .child(
      row()
        .justify_between()
        .child(label("No changes or model calls"))
        .child(
          action(
            "demo-done",
            "Return to setup",
            (cx) => v.setup(cx, null),
            s.pending,
          ).w(156),
        ),
    );
  return card;
}
function importCard(v, locked) {
  const s = v.state,
    p = s.importPreview,
    t = theme();
  const card = setupCard(
    "Import an existing factory",
    "Choose a folder containing factory.yaml. Sheep Factory checks the files before you review the workflow.",
  );
  const directory = p?.directory;
  card.child(
    row()
      .mt(7)
      .px(14)
      .h(56)
      .flex_nowrap()
      .border_1()
      .border_color(t.border)
      .rounded(7)
      .child(icon("folder"))
      .child(
        text(
          directory
            ? directory.replace(/^\/Users\/[^/]+/, "~")
            : s.pending
              ? "Checking files…"
              : "Choose a factory folder",
        )
          .font_family("Menlo")
          .flex_1()
          .truncate()
          .tooltip(directory || "factory.yaml"),
      )
      .child(
        button(
          "change-folder",
          p ? "Change…" : "Choose…",
          (cx) => v.chooseFactory(cx),
          "",
          locked,
        ),
      ),
  );
  if (p) {
    const count = (n, what) => n + " " + what + (n === 1 ? "" : "s");
    const result = (message) =>
      row()
        .flex_nowrap()
        .child(icon("check", t.ansi2, 14))
        .child(text(message, t.ansi2).flex_1());
    card
      .child(result("Valid factory.yaml"))
      .child(
        result(
          count(p.workers, "worker") +
            " and " +
            count(p.prompts, "stage prompt") +
            " found",
        ),
      );
    for (const check of p.checks)
      card.child(result("Independent check configured  ·  " + check));
    if (!p.checks.length)
      card.child(label("No independent checks configured."));
  }
  return card
    .child(
      row()
        .mt(v.narrow ? 8 : 58)
        .child(icon("lock"))
        .child(label("The source folder stays unchanged.")),
    )
    .child(rule())
    .child(
      row()
        .justify_between()
        .child(
          link(
            "exit-setup",
            "Back to setup",
            (cx) => v.setup(cx, null),
            "back",
            s.pending,
            t.foreground,
          ),
        )
        .child(
          action(
            "import-and-review",
            "Edit workflow   →",
            (cx) =>
              v.submit(cx, {
                command: "import",
                directory,
                revision: p.revision,
              }),
            locked || !p,
          ).w(166),
        ),
    );
}
export function factorySetup(v, body, data, locked) {
  if (v.state.setup === "demo") return centered(body, demo(v, data.examples));
  if (v.state.setup === "import") return centered(body, importCard(v, locked));
  basics(v, body, locked);
}
