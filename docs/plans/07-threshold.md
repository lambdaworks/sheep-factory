# Iteration 07. Investigate a threshold change

[Documentation](../README.md) · Requires [06 Measure real owner outcomes](../plans/06-quality.md)

Show exactly which decisions a proposed threshold would change.

## Scope

[Product and panel](../specs/01-product.md) · [Shadow scoring and quality metrics](../specs/06-quality.md) · [Proposals and replay](../specs/07-improvement.md)

Requirements cover UI-2, QA-2, QA-3, IMP-1, IMP-2, IMP-3, IMP-4.

[ADR 0001](../adr/0001-desktop.md) · [ADR 0006](../adr/0006-gates.md) · [ADR 0007](../adr/0007-shadow.md) · [ADR 0008](../adr/0008-experiments.md) · [ADR 0009](../adr/0009-activation.md)

## Implementation order

1. Encode the two documented synthetic histories as deterministic fixtures in the replay engine.
2. Group distinct failures and emit deduplicated patterns with denominators. Add manual investigation.
3. Generate a bounded threshold diff against the pinned revision. Validate the candidate.
4. Freeze a comparison protocol and apply both thresholds to held-out scores. Preserve the changed case IDs.
5. Build Improve with evidence, regressions, rejection and suppression. Keep activation disabled.

## Acceptance checks

- [x] Run `node src/cli.ts improve examples` at the repository root and verify both histories.
- [x] Count ten retries of one task as one observation. Exclude overlapping discovery cases.
- [x] Confirm nine pairs cannot meet a twenty-pair protocol. Reject the draft and repeat discovery.

## Exit criteria

Implemented on 2026-12-16. The [Improve walkthrough](../../README.md#investigate-a-threshold-change) shows both histories, protocol selection, replay and rejection. [ADR 0008](../adr/0008-experiments.md) records the evidence split. No model, new delivery or activation is required for replay.

## Verification

```sh
node src/cli.ts improve examples
npm run typecheck
npm test -- test/live/quality-live.ts test/live/panel-desktop.ts test/live/panel-native.ts test/live/panel-live.ts test/live/delivery-live.ts test/live/core.ts
```

Type checking and all 96 tests passed. The live Desktop run retained the reminders tree `c94014a41d2e24d6a100b1a405728d37959986fe` in a temporary checkout.

- [Replay tests](../../src/improve/replay.test.ts) verify both nine-case histories, distinct tasks, the 100-task window, overlapping cases and protocol limits.
- [Project tests](../../test/integration/improve-project.test.ts) exercise the CLI and panel against temporary SQLite stores. A nine-pair report stays inconclusive. A later twenty-pair report can qualify without changing the active revision. Tests cover binding changes, missing evidence, rejection, suppression, backups and replay after deleting the original factory directory.
- The [native checker](../../test/live/panel-native.ts) covers the discovery list, synthetic examples and proposal detail. The [Desktop exercise](../../test/live/panel-desktop.ts) visits Improve after completing the reminders example and verifies that the demo stays out of production discovery.

Continue with [08 Compare behavior on pinned tasks](../plans/08-benchmarks.md).
