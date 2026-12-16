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
