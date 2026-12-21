// Shared by the offline importer and the bundled Desktop checker.
const schemas = [
  ["factory", /^factory\.yaml$/],
  ["import", /^imports\/[^/]+\.ya?ml$/],
  ["worker", /^workers\/(?:@[^/]+\/)?[^/]+\/worker\.md$/],
  ["automation", /^automations\/(?:@[^/]+\/)?[^/]+\/automation\.md$/],
  ["scorer", /^scorers\/(?:@[^/]+\/)?[^/]+\/scorer\.md$/],
  ["runner", /^runners\/(?:@[^/]+\/)?[^/]+\.yaml$/],
  ["webhook", /^webhooks\/[^/]+\.yaml$/],
  ["benchmark-suite", /^benchmarks\/[^/]+\/suite\.yaml$/],
  ["benchmark-task", /^benchmarks\/[^/]+\/tasks\/[^/]+\.yaml$/],
  ["settings", /^settings\/[^/]+\.yaml$/],
  ["component-exports", /^warp-factory-component-exports\.yaml$/],
] as const;

export type SchemaName = (typeof schemas)[number][0];

export function resourceSchema(path: string) {
  return schemas.find(([, pattern]) => pattern.test(path))?.[0];
}
