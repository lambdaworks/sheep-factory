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

export function overrideParent(path: string) {
  const match =
    /^(workers|automations|scorers|runners)\/@([^/]+)\/([^/]+)/.exec(path);
  if (!match || !resourceSchema(path)) return;
  const name = match[1] === "runners" ? match[3]!.slice(0, -5) : match[3];
  return match[2] + "/" + name;
}
