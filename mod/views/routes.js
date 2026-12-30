import { theme } from "herdr";
import { button, field, note, row, stack, text, trackField } from "./shared.js";
import { selector } from "./selector.js";
import { icon, link, title, rule } from "./workflow-ui.js";
import { buildStage, stageTitle } from "../model.js";
import { gateComparison } from "../check.js";

function destination(stages, name) {
  const index = stages.findIndex((s) => s.name === name);
  return index < 0 ? "End scope" : stageTitle(stages, index);
}

const turn = 40;

export function returnPath(color) {
  return stack()
    .absolute()
    .right(-turn)
    .w(turn)
    .child(
      stack()
        .absolute()
        .size_full()
        .border_r_1()
        .border_t_1()
        .border_b_1()
        .border_color(color)
        .rounded_r(12),
    )
    .child(
      row()
        .absolute()
        .left(-4)
        .top(-6.5)
        .child(icon("left", color, 14)),
    );
}

export function branchMap(v, form, { tile, step, reworkPath }) {
  const t = theme();
  const nav = stack()
    .gap(0)
    .pr(turn + 32);
  if (!v.narrow && !v.compactWorkflow)
    nav.w(256).border_r_1().border_color(t.border);
  const { stages } = form;
  const build = buildStage(form);
  const checks = form.checks ?? form.settings?.checks;
  const line = (symbol, caption, color = t.muted, detail = caption) =>
    row()
      .flex_nowrap()
      .gap(6)
      .h(20)
      .pl(10)
      .child(icon(symbol, color, 14))
      .child(text(caption, color, 12).flex_1().truncate().tooltip(detail));
  const links = () =>
    stack()
      .relative()
      .ml(19)
      .py(6)
      .min_h(34)
      .justify_center()
      .gap(0)
      .border_l_1()
      .border_color(t.muted);
  const down = () =>
    row()
      .absolute()
      .bottom(-2)
      .left(-7.5)
      .child(icon("down", t.muted, 14));
  function routes(group, next, from, following) {
    if (typeof next === "string") {
      group.child(line("right", destination(stages, next)));
      return;
    }
    const forward = next.find((edge) => edge.stage === following);
    const choices = next.filter(
      (edge) =>
        edge !== forward ||
        gateComparison(edge.when)?.value !== destination(stages, following),
    );
    if (forward && choices.length === 1 && choices[0].stage === from) {
      const loop = choices[0];
      group.child(
        returnPath(t.muted)
          .top(-step / 2)
          .bottom(15.5),
      );
      group.child(
        row()
          .h(20)
          .flex_nowrap()
          .gap(7)
          .child(stack().h(1).w(12).bg(t.muted))
          .child(
            text(gateComparison(loop.when)?.value ?? loop.when, t.accent, 12)
              .truncate()
              .tooltip(loop.when + " → " + destination(stages, from)),
          )
          .child(stack().h(1).flex_1().bg(t.muted)),
      );
      group.child(down());
      return;
    }
    for (const edge of choices) {
      const target = destination(stages, edge.stage);
      const answer = gateComparison(edge.when)?.value;
      const caption = answer
        ? edge.stage === from || answer === target
          ? answer
          : answer + " → " + target
        : target + " · " + edge.when;
      group.child(
        line(
          edge.stage === from ? "reset" : "branch",
          caption,
          t.accent,
          edge.when + " → " + target,
        ),
      );
    }
    if (forward) group.child(down());
  }
  function stage(parent, i, following) {
    const current = stages[i];
    parent.child(tile(i));
    const group = links();
    if (current.start) {
      group.child(note("Inside " + stageTitle(stages, i)).pl(10));
      routes(group, current.start);
    }
    if (i === build && checks?.length)
      group.child(line("check", "Independent checks"));
    const gates = current.gateOrder ?? [];
    if (gates.length)
      group.child(
        line(
          "question",
          gates.length +
            (gates.length === 1 ? " question for you" : " questions for you"),
          t.ansi3,
          gates.map((name) => current.gates[name].prompt).join("\n"),
        ),
      );
    if (
      current.gates?.disposition ||
      current.kind === "review" ||
      current.to === following
    )
      group.child(down());
    else routes(group, current.to, current.name, following);
    parent.child(group);
  }
  nav.child(title("Stages", 17).mb(16));
  if (Array.isArray(form.start)) {
    const start = links().child(note("Start").pl(10));
    routes(start, form.start);
    nav.child(start);
  }
  const main = stages.filter((s) => !s.parent && !s.offPath);
  const tail = stack().relative().gap(0);
  let parent = nav;
  for (const [i, item] of main.entries()) {
    const index = stages.indexOf(item);
    if (index === build) parent = tail;
    stage(parent, index, main[i + 1]?.name);
  }
  tail.child(tile(stages.length)).child(
    reworkPath()
      .top(step / 2)
      .bottom(step / 2),
  );
  nav
    .child(tail)
    .child(links().min_h(26).child(down()))
    .child(
      row()
        .pl(12)
        .gap(6)
        .child(icon("stop", t.muted, 14))
        .child(note("Accept or discard")),
    );
  const other = stages.filter((s) => s.offPath);
  if (other.length) {
    nav
      .child(rule().my(12))
      .child(title("Off path  ·  " + other.length, 14).mb(10));
    for (const item of other) stage(nav, stages.indexOf(item));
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
      .child(title("Next stage", 14))
      .child(
        link(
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
          null,
          v.state.pending,
        ).h(22),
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
