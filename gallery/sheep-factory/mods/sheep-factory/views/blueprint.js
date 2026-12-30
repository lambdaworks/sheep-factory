import { selector } from "./selector.js";
import { diagram } from "./workflow.js";
import { split } from "./workflow-ui.js";
import { buildStage, buildTitle, label } from "../model.js";
import { modelSummary } from "./model-picker.js";
import { editableGraph } from "./factory-editor.js";
import { Editor } from "gpui-base";
import { theme } from "herdr";
import {
  short,
  row,
  stack,
  text,
  note,
  heading,
  section,
  button,
  path,
  controls,
} from "./shared.js";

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

export function reader(v, body, b, file) {
  const s = v.state,
    d = s.data,
    locked = !controls(v) || s.loading;
  const pinned = d.revisions.find((r) => r.digest === b.revision);
  const active = b.revision === d.activeRevision;
  const compare = (cx) => v.factoryAction(cx, "revision", b.revision);
  const revisions = row().child(
    selector(
      v,
      "select-revision",
      short(b.revision),
      "history",
      d.revisions.map((r, i) => ({
        id: "history-revision-" + i,
        label: short(r.digest),
        detail:
          r.digest === d.activeRevision ? "Active" : r.imported?.slice(0, 10),
        selected: r.digest === b.revision,
        pick: (cx) => {
          if (r.digest !== b.revision) v.navigate(cx, "YAML", null, r.digest);
        },
      })),
      { disabled: locked },
    ),
  );
  revisions.child(
    note(
      [
        active ? "Active" : null,
        pinned?.imported?.slice(0, 16).replace("T", " · "),
      ]
        .filter(Boolean)
        .join("  ·  "),
    ).flex_1(),
  );
  if (!active && d.activeRevision)
    revisions.child(
      button(
        "preview-revision",
        "Preview restore",
        compare,
        "",
        locked || !b.ready,
      ),
    );
  body.child(revisions);
  const files = row()
    .justify_between()
    .child(
      selector(
        v,
        "revision-source-file",
        file.path,
        "file",
        b.sources.map((name, index) => ({
          id: "revision-file-" + index,
          icon: "file",
          label: name,
          selected: name === file.path,
          pick: (cx) => v.inspectSource(cx, b.revision, index),
        })),
        {
          width: 382,
          search: "Find file…",
          max: v.narrow ? 175 : 245,
          disabled: locked,
        },
      ),
    );
  if (!active && d.activeRevision)
    files.child(
      button(
        "compare-revision",
        "Compare with active  →",
        compare,
        "link",
        locked || !b.ready,
      ).text_color(theme().accent),
    );
  body.child(files);
  if (file.error) {
    body
      .child(text(file.error, theme().blocked))
      .child(row().child(sourceLink(v, b, file.path, "Retry", "retry")));
  } else if (!file.loaded) body.child(note("Loading source…"));
  else
    body.child(
      Editor.new(v.source)
        .min_w(0)
        .min_h(0)
        .flex_1()
        .rounded(8)
        .bg(theme().background),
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
    .child(text(stage.start ? "Nested scope" : stage.prompt));
  const openStage = (name, caption) =>
    button(
      "open-stage-" + name,
      caption,
      (cx) => {
        v.state.stageIndex = b.stages.findIndex((s) => s.name === name);
        cx.notify();
      },
      "link",
    );
  if (stage.parent) card.child(openStage(stage.parent, "← " + stage.parent));
  if (stage.start)
    for (const child of b.stages.filter((s) => s.parent === stage.name))
      card.child(openStage(child.name, child.name + " · " + child.mode));
  if (stage.offPath) card.child(note("Off path · Skipped on runs from Start."));
  for (const [i, name] of (stage.gateOrder ?? []).entries()) {
    const gate = stage.gates[name];
    card
      .child(text("Gate " + (i + 1) + "  ·  " + name))
      .child(note(gate.prompt + "  ·  " + gate.outputs));
    if (gate.when) card.child(note("Ask when " + gate.when));
  }
  if (!stage.gates?.disposition && Array.isArray(stage.to))
    for (const [i, edge] of stage.to.entries())
      card.child(note(i + 1 + ". " + edge.when + " → " + edge.stage));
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
  if (index === buildStage(b) || index === b.stages.length - 1) {
    const checks = section(
      "INDEPENDENT CHECKS   /   AFTER " + buildTitle(b).toUpperCase(),
    );
    for (const check of b.settings.checks)
      checks.child(
        row()
          .child(text(check.id))
          .child(path(check.argv.join(" "), v.narrow)),
      );
    checks.child(
      note(
        "Checks run on the patch. New regression tests also run on the original code for comparison.",
      ),
    );
    body.child(checks);
  }
  if (index === b.stages.length - 1)
    body.child(
      note(
        "Blocking findings prevent acceptance. The owner makes the final decision.",
      ),
    );
}

function rules(v, body, b) {
  const stage = b.stages.at(-1),
    gate = stage.gates.disposition;
  const card = section("OWNER DECISION")
    .child(text(gate.prompt).font_semibold())
    .child(note(gate.outputs));
  for (const edge of stage.to) card.child(text(edge.when + " → " + edge.stage));
  card.child(
    note(
      "Acceptance requires successful checks and no blocking findings. Accepted changes stay on a local branch.",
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
  for (const [i, scorer] of (
    b.scorers ?? (b.scorer ? [b.scorer] : [])
  ).entries())
    scoring
      .child(text(scorer.name + " · " + scorer.model))
      .child(
        note(
          (scorer.target
            ? label(scorer.target.kind) + " " + scorer.target.names.join(", ")
            : "Task") +
            " passing score " +
            scorer.passingScore +
            " · Sample " +
            scorer.samplingRate +
            "%",
        ),
      )
      .child(
        row().child(
          sourceLink(
            v,
            b,
            scorer.source,
            "Scorer rubric",
            "scorer" + (i ? "-" + i : ""),
          ),
        ),
      );
  body.child(scoring);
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
    .child(heading(b?.name || "Factory"));
  const opening = s.pending || (s.loading && s.online && !s.notice);
  if (editableGraph(s) && opening) return body.child(note("Opening factory…"));
  const tools = row();
  tools.child(
    button(
      "import",
      "Validate & import…",
      (cx) => v.chooseFactory(cx),
      "",
      locked,
    ),
  );
  body.child(title.child(tools));
  if (!d.revisions.length) {
    body
      .child(
        text(
          "Choose a local directory containing factory.yaml. Review the stages before binding it to this checkout.",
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
  if (b?.inspection) {
    body.child(
      note(
        "Source only. Finish the current draft before editing another factory.",
      ),
    );
    for (const [index, file] of b.sources.entries())
      body.child(
        button(
          "inspect-file-" + index,
          file,
          (cx) => v.inspectSource(cx, b.revision, index),
          "link",
          locked,
        ),
      );
    return;
  }
  if (!b || !b.stages[0]?.promptSource) {
    if (!d.diagnostic) body.child(note("Loading stages…"));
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
          b.settings.checks.map((c) => c.argv.join(" ")).join(", ") ||
            "No automated checks",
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
  modelSummary(v, info, b);
  const actions = row();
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
  if (inspecting && d.activeRevision && b.source)
    actions.child(
      button(
        "review-import",
        "Review changes",
        (cx) => v.factoryAction(cx, "revision", b.revision),
        "primary",
        locked || !b.ready,
      ),
    );
  if (!d.activeRevision || inspecting) info.child(actions);
  body.child(info);
  const current = Math.min(b.stages.length, s.stageIndex ?? 0);
  const graph = diagram(v, null, { form: b, index: current });
  const pane = stack().flex_1();
  if (current === b.stages.length) rules(v, pane, b);
  else stageView(v, pane, b, current);
  body.child(split(v, graph, pane));
}
