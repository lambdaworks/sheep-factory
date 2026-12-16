// Only a fixed instruction can cross from discovery into a worker prompt.
const rules = [
  {
    kind: "duplicates",
    match: /duplicat|processed twice|repeated|retry|idempoten/i,
    instruction: "Keep the first record for each stable ID.",
  },
  {
    kind: "boundary",
    match: /boundary|off.by.one|limit|empty|zero/i,
    instruction:
      "Exercise both sides of the reported boundary and verify the nearest valid input still works.",
  },
  {
    kind: "ordering",
    match: /order|sort|sequence/i,
    instruction:
      "Preserve stable input order for ties and include a regression test covering equal keys.",
  },
  {
    kind: "regression",
    match: /./,
    instruction:
      "Reproduce the reported failure on the original code and assert an adjacent success case in the regression test.",
  },
];
export function policy(reason: string) {
  return rules.find((r) => r.match.test(reason)) ?? rules[3]!;
}
