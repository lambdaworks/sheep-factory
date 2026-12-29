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

export function workflowAdapters(
  count: number,
  graph = false,
  gates = false,
  policy = false,
  shared = false,
  mcp = false,
  harnesses: string[] = [],
): Record<string, string> {
  const pinned: Record<string, string> = gates
    ? { blueprint: "ordered-gates-v1" }
    : graph
      ? { blueprint: "ordered-sessions-v1" }
      : count !== 3
        ? { analysis: "read-only-v1" }
        : {};
  return {
    ...adapters,
    ...Object.fromEntries(
      harnesses
        .filter((h) => h !== "codex")
        .map((h) => [h, "structured-worker-v1"]),
    ),
    ...pinned,
    ...(shared ? { components: "shared-git-v1" } : {}),
    ...(policy ? { execution: "native-paths-v1" } : {}),
    ...(mcp ? { mcp: "broker-v1" } : {}),
  };
}
