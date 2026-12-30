import type { Edge, Factory } from "./portable.ts";

export const targets = (edges: Edge) =>
  typeof edges === "string" ? [edges] : edges.map((edge) => edge.stage);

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

export function routeIssues(root: Factory["blueprint"]) {
  const issues: { field: string; message: string }[] = [];
  const names = new Set<string>();
  function visit(
    scope: NonNullable<typeof root>,
    path: string,
    ancestors: string[],
  ) {
    if (scope.extends) return;
    const { stages, start } = scope;
    const incoming = new Map<string, string[]>();
    function edges(to: Edge, field: string, from?: string) {
      for (const [i, target] of targets(to).entries()) {
        if (!(from && target === "end") && !Object.hasOwn(stages, target)) {
          issues.push({
            field: field + (typeof to === "string" ? "" : "/" + i + "/stage"),
            message: from
              ? "Unknown destination. Choose a sibling stage or end."
              : "Start at a declared sibling stage.",
          });
          continue;
        }
        if (from) {
          const sources = incoming.get(target) ?? [];
          sources.push(from);
          incoming.set(target, sources);
        }
      }
    }
    edges(start.to, path + "/start/to");
    for (const [name, s] of Object.entries(stages)) {
      const at = path + "/stages/" + name;
      if (names.has(name))
        issues.push({
          field: at,
          message: "Use a globally unique stage name.",
        });
      names.add(name);
      edges(s.to, at + "/to", name);
      if (s.extends) continue;
      if (
        ancestors.includes(s.worker) ||
        (s.stages && s.worker === scope.worker)
      )
        issues.push({
          field: at + "/worker",
          message:
            "Worker cycle. Choose a worker outside the enclosing scopes.",
        });
      if (s.stages)
        visit({ worker: s.worker, start: s.start!, stages: s.stages }, at, [
          ...ancestors,
          scope.worker,
        ]);
    }
    const exits = new Set(["end"]);
    for (const key of exits)
      for (const name of incoming.get(key) ?? []) exits.add(name);
    const reachable = new Set(targets(start.to));
    for (const name of reachable)
      if (Object.hasOwn(stages, name))
        for (const next of targets(stages[name]!.to)) reachable.add(next);
    for (const name of reachable)
      if (
        !exits.has(name) &&
        Object.hasOwn(stages, name) &&
        targets(stages[name]!.to).every((n) => Object.hasOwn(stages, n))
      ) {
        issues.push({
          field: path + "/stages/" + name + "/to",
          message: "This stage cannot finish its scope. Provide a path to end.",
        });
        break;
      }
  }
  if (root) visit(root, "/blueprint", []);
  return issues;
}
