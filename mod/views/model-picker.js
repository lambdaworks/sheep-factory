import { theme } from "herdr";
import { button, field, note, row, stack, text } from "./shared.js";
import { modelIssue, planIssues } from "./model-checks.js";

function unavailable(catalog) {
  if (!catalog || catalog.source === "loading")
    return "Reading the local Codex catalog…";
  if (catalog.source === "missing")
    return "Codex was not found. Model IDs are unchecked.";
  if (catalog.source !== "bundled")
    return "Codex catalog unavailable. Model IDs are unchecked.";
}

export function modelSummary(v, body, plan, auth) {
  const catalog = v.state.catalog;
  const reason = unavailable(catalog);
  if (reason) return body.child(note(reason));
  const issues = planIssues(catalog, plan, auth === "api-key");
  for (const issue of issues) body.child(text(issue, theme().blocked, 12));
  body.child(
    note(
      (issues.length
        ? "Bundled Codex catalog"
        : "Model settings match the bundled Codex catalog") +
        " · Account access unchecked",
    ),
  );
}

export function chooseModel(v, input, id, cx) {
  input.set_value(id);
  v.state.modelPicker = null;
  v.state.notice = "";
  if (v.state.editing && v.factoryEdit) {
    v.factoryEdit.confirm = false;
    v.factoryEdit.status = "";
  }
  cx.notify();
}

export function modelField(v, title, input, settings, scorer = false) {
  const s = v.state,
    catalog = s.catalog;
  const pane = stack().child(field(title, input));
  const reason = unavailable(catalog);
  const local = scorer && settings.model === "herdr-checks-v1";
  if (reason) {
    pane.child(note(reason));
    if (!scorer) return pane;
  }
  const open = s.modelPicker === input;
  const choices = scorer
    ? [{ id: "herdr-checks-v1" }, ...(catalog?.models ?? [])]
    : catalog.models;
  const actions = row().child(
    button(
      "choose-model",
      open ? "Close list" : "Choose model…",
      (cx) => {
        s.modelPicker = open ? null : input;
        cx.notify();
      },
      "",
      s.pending,
    ),
  );
  if (local) actions.child(note("Local checks · No model call"));
  else if (!reason) {
    const issue = modelIssue(catalog, settings);
    if (!issue) actions.child(note("Matches bundled Codex catalog"));
    else pane.child(text(issue, theme().blocked, 12));
  }
  pane.child(actions);
  if (open) {
    const list = row();
    choices.forEach(({ id }, i) =>
      list.child(
        button(
          "model-option-" + i,
          id,
          (cx) => chooseModel(v, input, id, cx),
          settings.model === id ? "selected" : "",
          s.pending,
        ),
      ),
    );
    pane
      .child(list)
      .child(
        note(
          "You can also type a custom ID. The local list does not verify account access.",
        ),
      );
  }
  return pane;
}
