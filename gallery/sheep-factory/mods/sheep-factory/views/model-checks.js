export const efforts = ["minimal", "low", "medium", "high", "xhigh"];

export function effectiveSettings(inputs, prefix) {
  const reasoning = inputs[prefix + "reasoning"].value();
  const model = inputs[prefix + "model"].value().trim();
  const type =
    inputs[prefix + "harness"]?.value() || inputs.harness?.value() || "codex";
  const inherit = type === (inputs.harness?.value() || "codex");
  return {
    ...(type !== "codex" && { harness: type }),
    model:
      model ||
      (!inherit || inputs[prefix + "fallback"]?.value() === "codex"
        ? ""
        : inputs.model.value().trim()),
    reasoning:
      reasoning === "inherit"
        ? inherit
          ? inputs.reasoning.value()
          : "off"
        : reasoning,
  };
}

export function modelIssue(
  catalog,
  { model, reasoning, harness },
  api = false,
) {
  if (harness && harness !== "codex") return;
  if (!model) return "Codex chooses the model at runtime.";
  const entry = catalog?.models.find((item) => item.id === model);
  if (!entry)
    return (
      model +
      " is missing from the bundled list. Check the ID or keep it as a custom model."
    );
  if (api && entry.api === false)
    return model + " is not listed for API key use.";
  if (!reasoning || reasoning === "off") return;
  if (!entry.levels) return "Reasoning support for " + model + " is unknown.";
  if (entry.levels.includes(reasoning)) return;
  const allowed = efforts.filter((level) => entry.levels.includes(level));
  return (
    model +
    " does not list " +
    reasoning +
    " reasoning. " +
    (allowed.length
      ? "Choose " + allowed.join(", ") + " or Codex default."
      : "Choose Codex default.")
  );
}

export function planIssues(catalog, plan, api) {
  const groups = new Map();
  const add = (role, config) => {
    const issue = modelIssue(catalog, config, api);
    if (!issue) return;
    if (!groups.has(issue)) groups.set(issue, []);
    groups.get(issue).push(role);
  };
  plan.stages.forEach((stage, i) =>
    add(
      plan.stages.length === 3
        ? ["Scope", "Build", "Review"][i]
        : stage.name || stage.worker || "Stage " + (i + 1),
      stage,
    ),
  );
  if (plan.scorers) {
    for (const scorer of plan.scorers)
      if (scorer.model !== "herdr-checks-v1")
        add("Scorer " + scorer.name, scorer);
  } else if (plan.scorer && plan.scorer.model !== "herdr-checks-v1")
    add("Scorer", plan.scorer);
  return [...groups].map(([issue, roles]) => roles.join(", ") + " · " + issue);
}
