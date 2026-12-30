import { compatibilityNotice } from "./setup.js";
import { theme } from "herdr";
import { buildTitle, stageTitle } from "../model.js";
import { row, stack, text, note, short } from "./shared.js";
import {
  title,
  icon,
  label,
  link,
  rule,
  split,
  inset,
  viewSwitch,
} from "./workflow-ui.js";
import { showPane, diagram, workerUsage } from "./workflow.js";
import {
  editorControls,
  sourceSelector,
  openSource,
} from "./editor-controls.js";
import { sectionOf, selectedSkill } from "./factory-navigation.js";
import { coloredRows } from "./diff.js";
import { unifiedRows } from "./diff-model.js";

function hint(e, d, selected) {
  if (!e) {
    const stages = d.form?.stages ?? [];
    const source = stages.findIndex(
      (stage) => stage.promptFile === d.file?.path && stage.promptFile,
    );
    if (source >= 0)
      return (
        "This file supplies the stage prompt for " +
        stageTitle(stages, source) +
        "."
      );
    const stage = stages[selected];
    if (d.file?.completion?.kind === "workers")
      return (
        "Choose a worker" +
        (stage ? " for " + stageTitle(stages, selected) : "") +
        ". Press Ctrl+Space to see suggestions."
      );
    if (stage?.promptFile && d.file?.path === "factory.yaml")
      return (
        stageTitle(stages, selected) +
        " uses the " +
        stage.worker +
        " worker and the prompt in " +
        stage.promptFile +
        "."
      );
    return "Select a file to edit. Each change is validated and saved in this draft.";
  }
  const { index, form, pane, preview } = e;
  if (preview?.kind === "gates")
    return "Apply gates to update this draft for future runs.";
  if (preview?.kind === "routes")
    return "Apply routes to update the private draft, or cancel to keep the previous order.";
  if (preview?.kind === "insert")
    return "Preview only. Add this stage or cancel to continue.";
  if (preview?.kind === "create")
    return (
      "Preview only. This worker will run " +
      stageTitle(form.stages, index) +
      "."
    );
  if (preview?.kind === "override")
    return "Start with the shared instructions and tailor them for this worker.";
  if (pane === "rework")
    return "Select a stage to edit it or inspect what happens next.";
  if (pane === "shared")
    return "Shared edits apply to every worker that inherits the skill.";
  const worker = form.stages[index]?.worker;
  if (pane === "worker")
    return (
      "Changes apply to " +
      workerUsage(form, worker).replace(/, ([^,]+)$/, " and $1") +
      " in this draft."
    );
  if (pane === "skills")
    return "This worker can use its own skills and skills shared across the factory.";
  if (e.menu) {
    const name = stageTitle(form.stages, index);
    return (
      "Choose who runs " + name + ". The stage prompt stays with " + name + "."
    );
  }
  if (form.branched)
    return "Select a stage to edit its routes or use Source to change the graph.";
  return "Select a stage to edit it. Use + between stages to add a step.";
}

export function editorHeading(v, info, toolbar) {
  const errors = info?.controls;
  const s = v.state,
    d = v.factoryEdit,
    e = d.visual,
    t = theme();
  const setup = !s.data.activeRevision;
  const yaml = !e || e.pane === "changes";
  const locked = s.pending || !!e?.preview || e?.pane === "delete";
  const toggle = viewSwitch(
    v,
    yaml,
    (cx) =>
      e ? showPane(v, cx, null) : v.editFactory(cx, null, s.stageIndex ?? 0),
    (cx) => openSource(v, cx),
    locked || !!(d.diagnostic || errors),
    locked ||
      !!(
        e &&
        sectionOf(v) === "Skills" &&
        (!selectedSkill(v) || selectedSkill(v).remove)
      ),
  );
  const switches = row().gap(14);
  const stacked = yaml && v.compactWorkflow;
  if (errors && !toolbar && !stacked) switches.child(errors);
  switches.child(toggle);
  const head = stack().gap(10);
  if (toolbar) {
    const picker = editorControls(v, toolbar, switches, yaml);
    if (picker) head.child(row().child(picker));
    if (!e?.added || e.preview || e.menu || (e.pane && e.pane !== "changes"))
      return picker ? head : null;
  } else {
    const top = row().child(title("Edit workflow", v.narrow ? 21 : 26));
    if (yaml && !stacked && !s.fullSource) top.child(sourceSelector(v));
    head.child(top.child(row().flex_1().justify_end().child(switches)));
    if (stacked && (!s.fullSource || errors)) {
      const files = row().justify_between();
      if (!s.fullSource) files.child(sourceSelector(v));
      if (errors) files.child(errors);
      head.child(files);
    }
  }
  const added = e?.added;
  if (added && !e.preview && (!e.pane || e.pane === "changes") && !e.menu) {
    const stages = e.form.stages;
    const i = stages.findIndex((stage) => stage.name === added);
    const caption =
      e.pane === "changes"
        ? stageTitle(stages, i - 1) +
          " now leads to " +
          stageTitle(stages, i) +
          ". " +
          stageTitle(stages, i + 1) +
          " follows " +
          stageTitle(stages, i) +
          "."
        : stageTitle(stages, i) +
          " added between " +
          stageTitle(stages, i - 1) +
          " and " +
          stageTitle(stages, i + 1) +
          ".";
    head.child(
      row()
        .gap(15)
        .child(
          row()
            .child(
              e.pane === "changes"
                ? icon("visual", t.accent)
                : text("✓", t.ansi2, 15),
            )
            .child(text(caption, t.foreground, 14)),
        )
        .child(
          link(
            "undo-stage",
            "Undo",
            (cx) =>
              v.factoryAction(cx, "workflow", { kind: "undo", stage: added }),
            "reset",
            s.pending,
          ).h(22),
        ),
    );
  } else if (setup) {
    if (info?.message && !d.file?.completion)
      head.child(
        text("Line " + info.active.line + " · " + info.message, t.ansi1, 15),
      );
    else if (
      !e &&
      d.diagnostic &&
      ["unsupported", "unresolved"].includes(d.diagnostic.code)
    )
      head.child(compatibilityNotice(d.diagnostic, true));
    else head.child(text(hint(e, d, s.stageIndex), t.muted, 15));
  }
  return head;
}

export function yamlChanges(v, body) {
  const d = v.factoryEdit,
    e = d.visual,
    t = theme();
  const path = "factory.yaml";

  const change = e.diff.find((x) => x.path === path);
  const rows = unifiedRows(change?.patch ?? "").filter(
    (x) => x.kind !== "header",
  );
  const count = (kind) => rows.filter((x) => x.kind === kind).length;
  const pane = stack()
    .flex_1()
    .child(
      row()
        .justify_between()
        .child(text(path).font_family("Menlo"))
        .child(
          row()
            .child(text("+" + count("added"), t.ansi2))
            .child(text("−" + count("removed"), t.ansi1))
            .child(
              link(
                "edit-generated",
                "Edit file",
                (cx) => v.editFactory(cx, path),
                "edit",
                v.state.pending,
              ),
            ),
        ),
    )
    .child(rule());
  if (rows.length) {
    const available = (v.panelWidth ?? 820) - inset(v) * 2 - 24;
    const columns = Math.max(16, Math.floor(available / 7.4) - 6);
    let line = 0;
    const numbered = [];
    for (const row of rows) {
      if (row.kind === "hunk") {
        line = Number(row.line.match(/\+(\d+)/)?.[1] ?? 0);
        if (numbered.length) numbered.push({ kind: "header", line: "    …" });
        continue;
      }
      if (!row.line) continue;
      const marker = row.kind === "context" ? String(line) : row.line[0];
      if (row.kind !== "removed") line++;
      const chars = Array.from(row.line.slice(1));
      let offset = 0;
      do {
        let end = Math.min(chars.length, offset + columns);
        if (end < chars.length) {
          const space = chars.slice(offset, end).lastIndexOf(" ");
          if (space >= columns / 2) end = offset + space + 1;
        }
        const prefix = offset ? "   " : marker.padStart(3);
        numbered.push({
          kind: row.kind,
          line: prefix + "   " + chars.slice(offset, end).join(""),
        });
        offset = end;
      } while (offset < chars.length);
    }
    pane.child(
      stack()
        .id("workflow-diff")
        .flex_1()
        .min_h(0)
        .overflow_y_scrollbar()
        .child(coloredRows(numbered)),
    );
  } else pane.child(label("No workflow changes."));
  body.child(pane.min_h(0).overflow_hidden());
}

export function setupSummary(v, body) {
  const s = v.state,
    e = v.factoryEdit.visual,
    r = s.factoryReview,
    t = theme();
  const { inputs, form } = e;
  const back = (cx, pane) => {
    s.factoryReview = null;
    showPane(v, cx, pane);
  };
  body
    .child(
      row()
        .justify_between()
        .child(title("Review your factory", 26))
        .child(text("✓  Validated", t.ansi2, 14)),
    )
    .child(
      text(
        r.destination
          ? "Sheep Factory will write " +
              r.files.length +
              " files in " +
              r.destination.replace(/^\/Users\/[^/]+/, "~") +
              ". Nothing will be committed."
          : r.setupFolder && r.changes.length
            ? "Saving updates " +
              r.setupFolder.replace(/^\/Users\/[^/]+/, "~") +
              " for future runs. Nothing will be committed."
            : "These settings apply to future runs in this checkout.",
        t.muted,
        15,
      ),
    );
  const name = inputs.name.value(),
    thinking = inputs.reasoning.value();
  const pane = stack()
    .flex_1()
    .gap(r.destination ? 12 : 16)
    .child(
      row()
        .justify_between()
        .child(title(name).flex_1().truncate())
        .child(
          link(
            "edit-basics",
            "Edit basics",
            (cx) => back(cx, "basics"),
            "edit",
            s.pending,
          ),
        ),
    );
  const model = inputs.model.value() || "Codex default";
  const reasoning =
    thinking === "off"
      ? "Codex default"
      : thinking.charAt(0).toUpperCase() + thinking.slice(1);
  for (const [key, value] of [
    ...(r.destination
      ? [["Model & thinking", model + "  ·  " + reasoning]]
      : [
          ["Default model", model],
          ["Thinking", reasoning],
        ]),
    ["Attempts", "Up to " + inputs.attempts.value() + " per task"],
    ["Tests", form.checks.map((c) => c.argv.join(" ")).join(", ")],
  ])
    pane.child(
      row()
        .justify_between()
        .child(label(key))
        .child(text(value).font_medium()),
    );
  pane.child(rule());
  if (r.destination) {
    const path = r.destination.slice(s.data.root.length + 1) + "/";
    const files = stack()
      .gap(6)
      .child(
        row()
          .flex_nowrap()
          .child(icon("folder"))
          .child(
            text(path)
              .font_family("Menlo")
              .flex_1()
              .truncate()
              .tooltip(r.destination),
          )
          .child(text(r.files.length + " new files", t.ansi2)),
      );
    for (const file of r.files)
      files.child(
        row()
          .flex_nowrap()
          .child(icon("plus", t.ansi2, 13))
          .child(
            text(file, t.foreground, 12)
              .font_family("Menlo")
              .flex_1()
              .truncate()
              .tooltip(file),
          ),
      );
    pane.child(files);
  } else
    pane
      .child(title("Your approval is required", 16))
      .child(
        label(
          "Review the patch and test results before accepting it locally. Rework returns to " +
            buildTitle(form) +
            ".",
        ),
      );
  pane.child(
    row()
      .justify_between()
      .child(
        link(
          "inspect-setup",
          "Inspect files",
          (cx) => {
            s.factoryReview = null;
            v.showYaml(cx);
          },
          "file",
          s.pending,
        ),
      )
      .child(note("Revision " + short(r.candidate))),
  );
  body.child(split(v, diagram(v, null, { form, summary: true }), pane).mt(14));
}
