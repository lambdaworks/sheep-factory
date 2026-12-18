import { theme } from "herdr";
import { fileGroups, stageTitle } from "../model.js";
import { row, stack, text, button, note, short } from "./shared.js";
import { title, icon, label, link, rule, split, inset } from "./workflow-ui.js";
import { showPane, diagram, workerUsage } from "./workflow.js";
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
  return "Select a stage to edit it. Use + between stages to add a step.";
}

export function editorHeading(v, problems = [], jump) {
  const s = v.state,
    d = v.factoryEdit,
    e = d.visual,
    t = theme();
  const setup = !s.data.activeRevision;
  const yaml = !e || e.pane === "changes";
  const toggle = row()
    .gap(2)
    .p(3)
    .border_1()
    .border_color(t.input)
    .rounded(9)
    .bg(t.chrome);
  for (const [id, name, asset, current] of [
    ["Blueprint", "Visual", "visual", !yaml],
    ["YAML", "YAML", "yaml", yaml],
  ]) {
    const color = current ? t.foreground : t.muted;
    toggle.child(
      button(
        "section-" + id,
        row()
          .gap(6)
          .child(icon(asset, color, 14))
          .child(text(name, color, 13)),
        (cx) => {
          if (current) return;
          if (id === "YAML") return v.showYaml(cx);
          if (e) return showPane(v, cx, null);
          v.editFactory(cx, null, s.stageIndex ?? 0);
        },
        current ? "selected" : "tab",
        s.pending || !!e?.preview,
      )
        .h(31)
        .px(15)
        .selected(!!current),
    );
  }
  const switches = row().gap(14);
  if (problems.length)
    switches.child(
      button(
        "jump-to-error",
        problems.length + (problems.length === 1 ? " error" : " errors"),
        jump,
        "link",
        s.pending,
      )
        .text_color(t.blocked)
        .bg(t.blocked.slice(0, 7) + "18")
        .tooltip("Go to the highlighted problem"),
    );
  switches.child(toggle);
  const head = stack()
    .gap(10)
    .child(
      row()
        .justify_between()
        .child(
          title(
            setup
              ? "Edit workflow"
              : e?.inputs.name.value() ||
                  d.form?.values.name ||
                  s.data.graph?.name ||
                  "Factory",
            setup ? 26 : 22,
          )
            .max_w(420)
            .truncate(),
        )
        .child(switches),
    );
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
            "↶  Undo",
            (cx) =>
              v.factoryAction(cx, "workflow", { kind: "undo", stage: added }),
            null,
            s.pending,
          ).h(22),
        ),
    );
  } else if (setup) head.child(text(hint(e, d, s.stageIndex), t.muted, 15));
  return head;
}

export function sourceLayout(v, nav, pane) {
  const split = v.narrow
    ? stack()
    : row().items_stretch().flex_nowrap().gap(18);
  return split
    .flex_1()
    .min_h(0)
    .overflow_hidden()
    .child(nav)
    .child(pane.flex_1().min_h(0).overflow_hidden());
}

export function sourceTree(v, selected, select) {
  const d = v.factoryEdit,
    t = theme();
  const nav = stack()
    .id("factory-source-files")
    .gap(8)
    .min_h(0)
    .overflow_y_scrollbar();
  if (v.narrow) nav.max_h(104);
  else nav.w(198).border_r_1().border_color(t.border);
  const paths = d.files.map((f) =>
    f.current === null && f.content === null ? null : f.path,
  );
  for (const [group, entries] of fileGroups(paths)) {
    const name =
      { "Worker instructions": "Workers", "Scoring rubrics": "Scoring" }[
        group
      ] ||
      group ||
      "Workflow";
    nav.child(
      text(name.toUpperCase(), t.muted, 11)
        .font_family("Menlo")
        .font_medium()
        .flex_none(),
    );
    const list = v.narrow ? row() : stack().gap(2);
    for (const { index, title, nested } of entries) {
      const f = d.files[index],
        value = f.current === null ? null : (f.editor?.value() ?? f.current);
      const symbol =
        nested || group === "Shared skills"
          ? "skills"
          : !group
            ? "yaml"
            : group === "Worker instructions"
              ? "worker"
              : "file";
      const active = f.path === selected;
      const content = row()
        .flex_1()
        .gap(7)
        .child(icon(symbol, active ? t.accent : t.muted, 14))
        .child(
          text(
            title,
            f.issues?.length ? t.blocked : active ? t.foreground : t.muted,
          )
            .flex_1()
            .truncate(),
        );
      if (f.issues?.length || value !== f.content)
        content.child(
          text(
            f.issues?.length ? f.issues.length : value === null ? "−" : "•",
            f.issues?.length ? t.blocked : t.accent,
          ),
        );
      list.child(
        button(
          "draft-file-" + index,
          content,
          (cx) => select(cx, f),
          active ? "selected" : "link",
          v.state.pending,
        )
          .h(30)
          .w(179)
          .px(10)
          .accessibility_label(f.path),
      );
    }
    nav.child(list);
  }
  return nav;
}

export function yamlChanges(v, body) {
  const d = v.factoryEdit,
    e = d.visual,
    t = theme();
  const path = "factory.yaml";
  const nav = sourceTree(v, path, (cx, f) => v.editFactory(cx, f.path));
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
    const available =
      (v.panelWidth ?? 820) - inset(v) * 2 - (v.narrow ? 0 : 216) - 24;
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
  body.child(sourceLayout(v, nav, pane));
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
        "These settings apply to future runs in this checkout.",
        t.muted,
        15,
      ),
    );
  const name = inputs.name.value(),
    thinking = inputs.reasoning.value();
  const pane = stack()
    .flex_1()
    .gap(16)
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
  for (const [key, value] of [
    ["Default model", inputs.model.value() || "Codex default"],
    [
      "Thinking",
      thinking === "off"
        ? "Codex default"
        : thinking.charAt(0).toUpperCase() + thinking.slice(1),
    ],
    ["Attempts", "Up to " + inputs.attempts.value() + " per task"],
    ["Tests", form.checks.map((c) => c.argv.join(" ")).join(", ")],
  ])
    pane.child(
      row()
        .justify_between()
        .child(label(key))
        .child(text(value).font_medium()),
    );
  pane
    .child(rule())
    .child(title("Your approval is required", 16))
    .child(
      label(
        "Review the patch and test results before accepting it locally. Rework returns to Build.",
      ),
    )
    .child(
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
