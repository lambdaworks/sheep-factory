import { parseDocument, isMap } from "yaml";
import { rootFile, unsupported } from "./source.ts";
import { targets } from "./route-validation.ts";
import { type Stage, type ResolvedFactory } from "./portable.ts";

export type PlannedStage = Omit<Stage, "stages" | "prompt"> & {
  name: string;
  prompt: string;
  mode: "inline" | "child";
  parent?: string;
  offPath?: boolean;
  gateOrder?: string[];
};
// This narrow form is the exact-answer shortcut offered in Visual.
// All other conditions retain their natural-language semantics.
export function gateComparison(condition: string) {
  const parts = /^Gate ("(?:[^"\\]|\\.)*") = ("(?:[^"\\]|\\.)*")$/.exec(
    condition,
  );
  if (!parts) return;
  try {
    return {
      name: JSON.parse(parts[1]!) as string,
      value: JSON.parse(parts[2]!) as string,
    };
  } catch {
    return;
  }
}

export function graph(
  tree: ResolvedFactory,
  staff: Record<string, { role: string }>,
) {
  const b = tree.factory.blueprint,
    at = "/blueprint";
  const reject = (message: string, field = at): never =>
    unsupported(rootFile, field, message);
  if (!b || b.extends) return reject("Use an explicit local blueprint.");
  const root = b.stages;
  const gates = Object.keys(root).filter((n) => root[n]!.gates?.disposition);
  const review = gates[0],
    gate = review && root[review];
  if (
    !gate ||
    gates.length !== 1 ||
    gate.stages ||
    !gate.gates?.disposition ||
    gate.gates.disposition.when !== undefined ||
    !Array.isArray(gate.to) ||
    gate.to.length !== 2 ||
    gate.to[1]!.stage !== "end"
  )
    return reject(
      "Use a single independent review with an unconditional final disposition gate. Route rework to Build and acceptance or discard to end.",
    );
  const build = gate.to[0]!.stage,
    builder = root[build];
  const role = (stage: Stage, expected: string, fallback: string) => {
    const actual = staff[stage.worker]!.role;
    return (
      actual === expected || (actual === "custom" && stage.worker === fallback)
    );
  };
  const starts = targets(b.start.to);
  if (
    !builder ||
    builder.stages ||
    !role(builder, "implement", "builder") ||
    !role(gate, "review", "reviewer") ||
    builder.worker === gate.worker ||
    starts.some((n) => root[n]!.worker !== b.worker || root[n]!.stages)
  )
    return reject(
      "Start with Foreman scope and keep a separate builder and independent reviewer.",
    );
  // Check every possible route in both phases. A model can never choose to skip
  // checks, repeat a writer, return to Scope or end without the owner gate.
  const pending = starts.map((name) => ({ name, built: false }));
  const checked = new Set<string>();
  for (const { name, built } of pending) {
    const key = JSON.stringify([name, built]);
    if (checked.has(key)) continue;
    checked.add(key);
    if (name === review) {
      if (!built) reject("Every path to review must pass through Build.");
      continue;
    }
    if (name === build && built) reject("Only the owner may return to Build.");
    for (const next of targets(root[name]!.to)) {
      if (next === "end" || starts.includes(next))
        reject(
          "Routes must reach the independent reviewer and owner disposition gate.",
          at + "/stages/" + name + "/to",
        );
      pending.push({ name: next, built: built || name === build });
    }
  }
  const stages: PlannedStage[] = [];
  // Objects are sorted in canonical manifests. Keep the declaration order separately,
  // including keys that JavaScript would otherwise enumerate as integer indices.
  const yaml = parseDocument(tree.source.read(rootFile), { stringKeys: true });
  function conditions(to: Stage["to"], field: string) {
    if (Array.isArray(to) && to.some((e) => !e.when.trim()))
      reject("Provide a condition for every ordered route.", field);
  }
  function add(
    scope: NonNullable<typeof b>,
    path: string,
    parent?: string,
    detached = false,
    keys: string[] = ["blueprint"],
  ) {
    conditions(scope.start.to, path + "/start/to");
    const order = new Set(targets(scope.start.to));
    for (const n of order)
      for (const next of targets(scope.stages[n]!.to))
        if (next !== "end") order.add(next);
    const names = [
      ...order,
      ...Object.keys(scope.stages).filter((n) => !order.has(n)),
    ];
    for (const name of names) {
      const { stages: children, ...s } = scope.stages[name]!,
        field = path + "/stages/" + name;
      let gateOrder: string[] = [];
      if (s.gates) {
        const mapping = yaml.getIn([...keys, "stages", name, "gates"], true);
        if (!isMap(mapping))
          return reject("Expected a gate mapping.", field + "/gates");
        gateOrder = mapping.items.map((pair) => String(pair.key));
        if (
          s.gates.disposition &&
          (name !== review || gateOrder.at(-1) !== "disposition")
        )
          reject(
            "Only the final gate of independent review can request disposition.",
            field + "/gates",
          );
        gateOrder = gateOrder.filter((k) => k !== "disposition");
        for (const key of gateOrder) {
          const g = s.gates[key]!;
          if (
            !key.trim() ||
            !g.prompt.trim() ||
            !g.outputs.trim() ||
            g.when?.trim() === ""
          )
            reject(
              "Provide a gate name, prompt and expected output. Omit an empty condition.",
              field + "/gates/" + key,
            );
        }
      }
      function reference(condition: string, available: string[], at: string) {
        const ref = gateComparison(condition);
        if (ref && (!available.includes(ref.name) || !ref.value.trim()))
          reject(
            "Choose a previously declared gate on this stage and a nonempty answer.",
            at,
          );
      }
      for (const [i, key] of gateOrder.entries()) {
        const when = s.gates![key]!.when;
        if (when)
          reference(
            when,
            gateOrder.slice(0, i),
            field + "/gates/" + key + "/when",
          );
      }
      if (Array.isArray(s.to))
        for (const [i, edge] of s.to.entries())
          reference(edge.when, gateOrder, field + "/to/" + i + "/when");
      conditions(s.to, field + "/to");
      const offPath = detached || !order.has(name);
      stages.push({
        name,
        ...s,
        ...(gateOrder.length ? { gateOrder } : {}),
        prompt: tree.prompts.get(name) ?? "",
        mode: s.worker === scope.worker ? "inline" : "child",
        ...(parent ? { parent } : {}),
        ...(offPath ? { offPath: true } : {}),
      });
      if (children)
        add(
          { worker: s.worker, start: s.start!, stages: children },
          field,
          name,
          offPath,
          [...keys, "stages", name],
        );
    }
  }
  add(b, at);
  // Keep the legacy presentation order and digest for the original fixture.
  const index = stages.findIndex((s) => s.name === review);
  stages.push(...stages.splice(index, 1));
  const extended =
    stages.some((s) => s.gateOrder) ||
    stages.length > 3 ||
    Array.isArray(b.start.to) ||
    Array.isArray(builder.to) ||
    Array.isArray(root[starts[0]!]!.to);
  return {
    worker: b.worker,
    start: b.start.to,
    stages,
    ...(extended ? { plan: { build, review: review! } } : {}),
  };
}
