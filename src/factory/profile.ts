export const checkRegistry = new Map([
  ["node-test", { id: "node-test", version: 1, argv: ["node", "--test"] }],
]);
export const adapters = {
  codex: "local-profile-v1",
  checks: "local-profile-v1",
};

export function canonical(value: unknown): string {
  return JSON.stringify(value, (_, entry) =>
    entry && typeof entry === "object" && !Array.isArray(entry)
      ? Object.fromEntries(
          Object.keys(entry)
            .sort()
            .map((k) => [k, entry[k]]),
        )
      : entry,
  );
}

// Owner rework identifies the sole stage allowed to produce a patch.
export function buildIndex(
  stages: {
    name: string;
    gates?: Record<string, unknown>;
    to: string | { stage: string }[];
  }[],
) {
  const routes = stages.find((s) => s.gates?.disposition)!.to;
  if (!Array.isArray(routes)) throw Error("Missing review routes.");
  return stages.findIndex((stage) => stage.name === routes[0]!.stage);
}

export function workflowAdapters(count: number, graph = false, gates = false) {
  if (gates) return { ...adapters, blueprint: "ordered-gates-v1" };
  if (graph) return { ...adapters, blueprint: "ordered-sessions-v1" };
  return count === 3 ? adapters : { ...adapters, analysis: "read-only-v1" };
}
