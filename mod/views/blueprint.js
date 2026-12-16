import { Editor } from "gpui-base";
import { theme } from "herdr";
import {
  short,
  row,
  text,
  note,
  heading,
  section,
  button,
  path,
  controls,
} from "./shared.js";

export function blueprint(v, body) {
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
