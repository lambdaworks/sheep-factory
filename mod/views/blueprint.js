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

const phases = ["Scope", "Build", "Review", "Owner"];

function sourceLink(v, b, file, title, id) {
  const index = b.sources.indexOf(file);
  return button(
    "source-" + id,
    title,
    (cx) => v.inspectSource(cx, b.revision, index),
    "",
    index < 0 || !controls(v),
  );
}

function reader(v, body, b, file) {
  body.child(
    row()
      .child(button("close-source", "← Blueprint", (cx) => v.back(cx)))
      .child(note("Read only · Revision " + short(b.revision))),
  );
  body.child(path(file.path, v.narrow));
  if (file.error) {
    body
      .child(text(file.error, theme().blocked))
      .child(row().child(sourceLink(v, b, file.path, "Retry", "retry")));
  } else if (!file.loaded) body.child(note("Loading source…"));
  else
    body.child(
      Editor.new(v.source).min_w(0).h(390).rounded(8).bg(theme().background),
    );
}

function stageView(v, body, b, index) {
  const stage = b.stages[index];
  const model = [
    stage.harness === "codex" ? "Codex" : stage.harness,
    stage.model,
    stage.reasoning && stage.reasoning + " reasoning",
  ]
    .filter(Boolean)
    .join(" · ");
  const card = section("WORKER   /   " + stage.worker + "   ·   " + stage.role)
    .child(
      row()
        .justify_between()
        .child(text(model).font_semibold())
        .child(
          sourceLink(v, b, stage.workerSource, "Worker instructions", "worker"),
        ),
    )
    .child(note("Stage · " + stage.name + "   ·   " + stage.mode))
    .child(text(stage.prompt));
  if (stage.inputs) card.child(note("Input · " + stage.inputs));
  if (stage.outputs) card.child(note("Output · " + stage.outputs));
  if (stage.promptSource)
    card.child(
      row()
        .child(
          sourceLink(
            v,
            b,
            stage.promptSource,
            stage.promptSource === "factory.yaml"
              ? "Inline prompt"
              : "Prompt file",
            "prompt",
          ),
        )
        .child(path(stage.promptSource, v.narrow)),
    );
  body.child(card);
  const skills = Object.entries(stage.skills);
  const list = section("SKILLS   /   " + skills.length);
  if (!skills.length) list.child(note("No skills assigned to this worker."));
  for (const [name, file] of skills) {
    const local = file.startsWith("workers/");
    const override =
      local && b.sources.includes("skills/" + name + "/SKILL.md");
    list.child(
      row()
        .child(sourceLink(v, b, file, name, "skill-" + name))
        .child(
          note(override ? "Worker override" : local ? "Worker only" : "Shared"),
        )
        .child(path(file, v.narrow)),
    );
  }
  body.child(list);
  if (index === 1 || index === 2) {
    const checks = section("INDEPENDENT CHECKS   /   AFTER BUILD");
    for (const check of b.settings.checks)
      checks.child(
        row()
          .child(text(check.id))
          .child(path(check.argv.join(" "), v.narrow)),
      );
    checks.child(
      note(
        "The regression test must fail on the original code and the suite must pass on the patch.",
      ),
    );
    body.child(checks);
  }
  if (index === 2)
    body.child(
      note(
        "Blocking findings prevent acceptance. The owner makes the final decision.",
      ),
    );
}

function rules(v, body, b) {
  const stage = b.stages[2],
    gate = stage.gates.disposition;
  const card = section("OWNER DECISION")
    .child(text(gate.prompt).font_semibold())
    .child(note(gate.outputs));
  for (const edge of stage.to) card.child(text(edge.when + " → " + edge.stage));
  card.child(
    note(
      "Acceptance requires a reproduced failure, a passing suite and no blocking findings. Accepted changes stay on a local branch.",
    ),
  );
  card.child(
    row().child(sourceLink(v, b, "factory.yaml", "View rules", "rules")),
  );
  body.child(card);
  const { shadowThreshold, shadowSamplingRate } = b.settings;
  const scoring = section("SCORING   /   RECOMMENDATIONS ONLY").child(
    text(
      shadowThreshold === undefined
        ? "Shadow scoring off"
        : "Threshold " +
            shadowThreshold +
            " out of 10 · Sample " +
            (shadowSamplingRate ?? 100) +
            "%",
    ),
  );
  if (b.scorer)
    scoring
      .child(text(b.scorer.name + " · " + b.scorer.model))
      .child(
        note(
          "Task passing score " +
            b.scorer.passingScore +
            " · Sample " +
            b.scorer.samplingRate +
            "%",
        ),
      )
      .child(
        row().child(
          sourceLink(v, b, b.scorer.source, "Scorer rubric", "scorer"),
        ),
      );
  body.child(scoring);
}

function sources(v, body, b) {
  const s = v.state;
  body.child(
    row()
      .child(
        button(
          "toggle-sources",
          s.showSources ? "Hide sources" : "Sources, checkout and revision",
          (cx) => {
            s.showSources = !s.showSources;
            cx.notify();
          },
        ),
      )
      .child(note(b.sources.length + " files")),
  );
  if (!s.showSources) return;
  const files = section("PINNED SOURCES")
    .child(path("Checkout · " + s.data.root, v.narrow))
    .child(
      b.source
        ? path("Imported from · " + b.source, v.narrow)
        : note("Stored factory revision"),
    )
    .child(path("Revision · " + b.revision, v.narrow));
  b.sources.forEach((file, i) =>
    files.child(
      row()
        .child(sourceLink(v, b, file, "View", i))
        .child(path(file, v.narrow)),
    ),
  );
  body.child(files);
}

export function blueprint(v, body) {
  const s = v.state,
    d = s.data,
    b = d.graph;
  const locked = !controls(v) || s.loading;
  if (s.source && s.source.revision === b?.revision)
    return reader(v, body, b, s.source);
  const inspecting = s.revision && s.revision !== d.activeRevision;
  const title = row()
    .justify_between()
    .child(heading(b?.name || "Blueprint"));
  title.child(
    button(
      "import",
      "Validate & import…",
      (cx) => v.chooseFactory(cx),
      "",
      locked,
    ),
  );
  body.child(title);
  if (!d.revisions.length) {
    body
      .child(
        text(
          "Choose a local directory containing factory.yaml. Review the blueprint before binding it to this checkout.",
        ),
      )
      .child(
        row().child(
          button(
            "setup-options",
            "More setup options",
            (cx) => v.setup(cx, null),
            "",
            s.pending,
          ),
        ),
      );
    return;
  }
  if (s.revision && b && s.revision !== b.revision)
    return body.child(note("Loading revision…"));
  if (d.diagnostic) body.child(text(d.diagnostic, theme().blocked));
  if (!b || !b.stages[0]?.promptSource) {
    if (!d.diagnostic) body.child(note("Loading blueprint…"));
    return;
  }
  const active = b.revision === d.activeRevision;
  const status = active
    ? "Active · Generation " + d.generation
    : d.activeRevision
      ? "Preview · Inactive"
      : "Preview · Unbound";
  const info = section(status.toUpperCase() + "   /   " + short(b.revision))
    .child(text("Every patch requires your approval.").font_semibold())
    .child(
      note(
        [
          b.settings.checks.map((c) => c.argv.join(" ")).join(", "),
          b.settings.maxAttempts +
            (b.settings.maxAttempts === 1 ? " attempt" : " attempts"),
          b.settings.shadowThreshold === undefined
            ? "Shadow scoring off"
            : "Shadow threshold " +
              b.settings.shadowThreshold +
              " · Advisory only",
        ].join("   ·   "),
      ),
    );
  const actions = row()
    .child(
      button(
        "validate",
        "Validate snapshot",
        (cx) => v.refresh(cx),
        "",
        s.pending || s.loading,
      ),
    )
    .child(note(b.ready ? "Validated" : "Unavailable"));
  if (!d.activeRevision) {
    info.child(note("Binding enables New run in this checkout."));
    actions.child(
      button(
        "bind",
        "Bind revision",
        (cx) => v.bindBlueprint(cx, b.revision),
        "primary",
        locked || !b.ready,
      ),
    );
  } else if (inspecting) {
    info.child(
      note("New deliveries still use " + short(d.activeRevision) + "."),
    );
    actions.child(
      button(
        "view-active",
        "View active",
        (cx) => v.navigate(cx, "Blueprint"),
        "",
        s.pending,
      ),
    );
  }
  body.child(info.child(actions));
  const tabs = row(),
    current = s.stageIndex ?? 0;
  phases.forEach((title, index) => {
    if (index) tabs.child(note("→"));
    tabs.child(
      button(
        "stage-" + index,
        title,
        (cx) => {
          s.stageIndex = index;
          cx.notify();
        },
        index === current ? "primary" : "",
        s.pending,
      ),
    );
  });
  body.child(tabs);
  if (current === 3) rules(v, body, b);
  else stageView(v, body, b, current);
  sources(v, body, b);
}
