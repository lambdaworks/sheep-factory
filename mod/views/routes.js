import { theme } from "herdr";
import { button, field, note, row, stack, text, trackField } from "./shared.js";
import { selector } from "./selector.js";
import { title, rule } from "./workflow-ui.js";
import { stageTitle } from "../model.js";

function destination(stages, name) {
  const index = stages.findIndex((s) => s.name === name);
  return index < 0 ? "End scope" : stageTitle(stages, index);
}

// Draw the actual destinations. A sibling's position in the list does not
// imply an edge, and disconnected stages stay selectable.
export function branchMap(v, form, index, choose, locked) {
  const nav = stack().gap(6);
  if (!v.narrow && !v.compactWorkflow)
    nav.w(230).pr(14).border_r_1().border_color(theme().border);
  const stages = form.stages;
  const routes = (next) =>
    typeof next === "string"
      ? "→ " + destination(stages, next)
      : next
          .map((e, n) => n + 1 + " → " + destination(stages, e.stage))
          .join("    ");
  const select = (i) => {
    const stage = stages[i];
    const b = button(
      "visual-tab-" + i,
      row()
        .flex_1()
        .justify_between()
        .child(text(stageTitle(stages, i)).truncate().flex_1())
        .child(note(stage.worker).truncate().max_w(85)),
      (cx) => choose(cx, i),
      index === i ? "selected" : "",
      locked,
    )
      .h(38)
      .w_full()
      .accessibility_label(stage.name + " · " + stage.worker);
    const item = stack().gap(4).child(b);
    if (stage.start) item.child(note("Inside  " + routes(stage.start)));
    if (
      stage.kind === "build" ||
      (!stage.gates?.disposition && stage.name === stages.at(-1).to[0].stage)
    )
      item.child(note("Independent checks"));
    item.child(
      text(
        stage.gates?.disposition || stage.kind === "review"
          ? "↓ Owner decision"
          : routes(stage.to),
        Array.isArray(stage.to) ? theme().accent : theme().muted,
        12,
      ),
    );
    return item;
  };
  nav.child(title("Stages", 17));
  if (Array.isArray(form.start))
    nav.child(note("Start  " + routes(form.start)));
  for (const [i, s] of stages.entries())
    if (!s.parent && !s.offPath) nav.child(select(i));
  nav.child(
    button(
      "visual-tab-" + stages.length,
      "Decision  ·  You",
      (cx) => choose(cx, stages.length),
      index === stages.length ? "selected" : "",
      locked,
    ).w_full(),
  );
  nav.child(note("Rework to Build or finish"));
  const other = stages.filter((s) => s.offPath);
  if (other.length) {
    nav.child(rule()).child(title("Off path  ·  " + other.length, 14));
    for (const s of other) nav.child(select(stages.indexOf(s)));
  }
  return nav;
}
function newEdge(v, control, stage, when = "") {
  return {
    stage,
    when: trackField(
      control(v, when, false, "Describe when to take this route"),
    ),
  };
}
export function stageRoutes(v, body, control, showPane) {
  const e = v.factoryEdit.visual,
    { index, form } = e;
  const current = form.stages[index];
  if (current.kind === "review") return;
  const to = current.to;
  body.child(
    row()
      .justify_between()
      .child(title("Next stage", 15))
      .child(
        button(
          "edit-routes",
          "Edit routes",
          (cx) => {
            const routes =
              typeof to === "string" ? [{ stage: to, when: "" }] : to;
            e.preview = {
              kind: "routes",
              stage: current.name,
              rows: routes.map((r) => newEdge(v, control, r.stage, r.when)),
            };
            cx.notify();
          },
          "link",
          v.state.pending,
        ),
      ),
  );
  if (form.branched) {
    const edges = typeof to === "string" ? [{ stage: to }] : to;
    for (const [n, edge] of edges.entries()) {
      const target = form.stages.findIndex((s) => s.name === edge.stage);
      body.child(
        button(
          "route-to-" + n,
          (edge.when ? String(n + 1) + "   " : "") +
            destination(form.stages, edge.stage),
          (cx) => showPane(v, cx, null, target),
          "",
          target < 0 || v.state.pending,
        ).w_full(),
      );
      if (edge.when) body.child(note(edge.when));
    }
    if (Array.isArray(to))
      body.child(
        note("First match wins. No match pauses the run for inspection."),
      );
  }
}
export function routeChange(p) {
  const rows = p.rows.map((r) => ({
    stage: r.stage,
    when: r.when.value().trim(),
  }));
  return {
    kind: "routes",
    stage: p.stage,
    to: rows.length === 1 && !rows[0].when ? rows[0].stage : rows,
  };
}
export function routeEditor(v, body, control, showPane) {
  const e = v.factoryEdit.visual,
    {
      preview: p,
      index,
      form: { stages },
    } = e;
  const current = stages[index];
  if (current.gateOrder?.length)
    body.child(
      note(
        "Compare an answer using Gate " +
          JSON.stringify(current.gateOrder[0]) +
          ' = "Investigate". Use the exact gate name and answer.',
      ),
    );
  const options = stages
    .filter((s) => s.parent === current.parent && s.kind !== "scope")
    .map((s) => s.name);
  if (current.parent || current.offPath) options.push("end");
  const locked = v.state.pending;
  const add = (cx) => {
    p.rows.push(
      newEdge(
        v,
        control,
        options.find((name) => !p.rows.some((r) => r.stage === name)) ??
          options[0],
      ),
    );
    cx.notify();
  };
  body.child(
    row()
      .justify_between()
      .child(title(stageTitle(stages, index) + " · Edit routes", 18))
      .child(button("add-route", "+ Add route", add, "", locked)),
  );
  body.child(
    note(
      "The first matching route wins. Leave the condition blank for a single unconditional route.",
    ),
  );
  for (const [j, r] of p.rows.entries()) {
    const move = (cx, delta) => {
      p.rows.splice(j, 1);
      if (delta) p.rows.splice(j + delta, 0, r);
      cx.notify();
    };
    const actions = row()
      .child(title("Route " + (j + 1), 14))
      .child(stack().flex_1());
    for (const [delta, caption, disabled] of [
      [-1, "Move up", j === 0],
      [1, "Move down", j === p.rows.length - 1],
      [0, "Remove", p.rows.length === 1],
    ]) {
      actions.child(
        button(
          "route-" + j + "-" + delta,
          caption,
          (cx) => move(cx, delta),
          "link",
          locked || disabled,
        ),
      );
    }
    body.child(rule()).child(actions);
    const fields = v.narrow ? stack() : row().items_start().gap(10);
    if (current.gateOrder?.length)
      body.child(
        selector(
          v,
          "compare-gate-" + j,
          "Use gate answer",
          "branch",
          current.gateOrder.map((name, i) => ({
            id: "compare-" + j + "-" + i,
            label: name,
            pick: (cx) => {
              r.when.set_value("Gate " + JSON.stringify(name) + ' = ""');
              r.when.focus();
              cx.notify();
            },
          })),
          { disabled: locked },
        ),
      );
    const condition = field("When", r.when);
    const dest = stack()
      .gap(6)
      .child(note("Go to"))
      .child(
        selector(
          v,
          "route-target-" + j,
          destination(stages, r.stage),
          "analysis",
          options.map((name, k) => ({
            id: "route-" + j + "-option-" + k,
            label: destination(stages, name),
            detail: name,
            selected: r.stage === name,
            pick: (cx) => {
              r.stage = name;
              cx.notify();
            },
          })),
          { field: true, disabled: locked },
        ),
      );
    body.child(
      fields
        .child(v.narrow ? condition : condition.flex_1())
        .child(v.narrow ? dest : dest.w(172)),
    );
  }
  const change = routeChange(p);
  const missing =
    Array.isArray(change.to) && change.to.some((edge) => !edge.when);
  body.child(
    note(
      missing
        ? "Enter a condition for every route."
        : "If no condition matches, the run pauses before the next stage.",
    ),
  );
  body.child(
    row()
      .justify_end()
      .child(
        button(
          "cancel-routes",
          "Cancel",
          (cx) => showPane(v, cx, null, index),
          "link",
          locked,
        ),
      )
      .child(
        button(
          "apply-routes",
          "Apply routes",
          (cx) => v.factoryAction(cx, "workflow", routeChange(p)),
          "primary",
          locked || missing,
        ),
      ),
  );
}
