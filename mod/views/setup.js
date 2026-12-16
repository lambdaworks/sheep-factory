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
import { replayView } from "./replay.js";

export function factorySetup(v, body, data, locked) {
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
    const issue = starterIssue(f);
    body.child(row().child(back()).child(heading("Review the starter")));
    const card = section("NODE PROJECT")
      .child(heading("Scope → Build → Review → Owner"))
      .child(
        text(
          "Run self-contained Node tests and review every patch before accepting it locally.",
        ),
      )
      .child(field("Factory name", f.name))
      .child(
        modelField(v, "Codex model", f.model, {
          model: f.model.value().trim(),
          reasoning: "medium",
        }),
      )
      .child(
        row()
          .child(
            button(
              "setup-advanced",
              s.moreSetup ? "Hide advanced settings" : "Advanced settings",
              (cx) => {
                s.moreSetup = !s.moreSetup;
                cx.notify();
              },
              "",
              locked,
            ),
          )
          .child(
            note(
              f.attempts.value() +
                " attempts  ·  Shadow threshold " +
                f.threshold.value(),
            ),
          ),
      );
    if (s.moreSetup)
      card
        .child(field("Maximum attempts per delivery", f.attempts))
        .child(field("Shadow threshold · 0 to 10", f.threshold))
        .child(
          note(
            "The threshold only affects recommendations. You decide whether to accept each patch.",
          ),
        );
    if (issue) card.child(text(issue, theme().blocked));
    body
      .child(card)
      .child(
        note(
          "Save an editable copy in private Factory storage. Review the stages before binding. No model runs or project files change during setup.",
        ),
      )
      .child(
        row().child(
          button(
            "create-and-review",
            "Create and review",
            (cx) => v.createFactory(cx),
            "primary",
            locked || !!issue,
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
        "Choose how agents will build and review patches. You decide which changes to keep. Setup leaves your checkout untouched.",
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
              " · Choose a revision in Factory to enable New run.",
          ),
        )
        .child(
          button(
            "review-saved",
            "Review in Factory",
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
      "Preview setup",
      "Create a factory",
      "Choose a model, attempt limit and shadow threshold for a local factory with owner review.",
      (cx) => v.setup(cx, "create"),
    ],
    [
      "import",
      "Import…",
      "Import an existing factory",
      "Choose a folder containing factory.yaml to validate and review its configuration.",
      (cx) => v.chooseFactory(cx),
    ],
    [
      "demo",
      "Try demo",
      "Explore sample reviews",
      "See how a higher threshold affects two sets of sample reviews. No Codex sign-in required.",
      (cx) => v.setup(cx, "demo"),
    ],
  ];
  for (const [key, title, summary, description, open] of options) {
    body.child(
      row()
        .flex_none()
        .p(14)
        .rounded(8)
        .bg(theme().background)
        .border_1()
        .border_color(theme().border)
        .child(
          stack()
            .flex_1()
            .child(text(summary).font_semibold())
            .child(note(description)),
        )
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
