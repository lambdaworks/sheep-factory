# Iteration 08. Compare behavior on pinned tasks

[Documentation](../README.md) · Requires [07 Investigate a threshold change](../plans/07-threshold.md)

Evaluate one builder instruction or skill edit under repeatable conditions.

## Scope

[Core execution and recovery](../specs/02-runtime.md) · [Factory configuration and compatibility](../specs/04-factory.md) · [Proposals and replay](../specs/07-improvement.md)

Requirements cover RUN-4, CFG-1, IMP-2, IMP-3, IMP-4.

[ADR 0001](../adr/0001-desktop.md) · [ADR 0003](../adr/0003-open-factory.md) · [ADR 0004](../adr/0004-execution.md) · [ADR 0005](../adr/0005-trust.md) · [ADR 0006](../adr/0006-gates.md) · [ADR 0007](../adr/0007-shadow.md) · [ADR 0008](../adr/0008-experiments.md) · [ADR 0009](../adr/0009-activation.md)

## Implementation order

1. Add suite and task validation with pinned commits and complete membership checks.
2. Define paired baseline and candidate runs with distinct clean copies, frozen tests and explicit budgets.
3. Create an isolated benchmark mode. Block publication, production side effects and feedback into discovery.
4. Record repeated trial order, results, costs, environment and missing cases. Implement protocol eligibility.
5. Add a comparison report with per-task wins, losses and incomplete pairs.

## Acceptance checks

- [x] Use a seeded retry fixture and a separate held-out case. Verify both arms start at identical commits.
- [x] Reject task leakage, missing task files, altered judges and unpinned references.
- [x] Inject timeout, budget exhaustion, a failed check and a mixed repeat. Confirm no incomplete comparison is eligible.

## Generated edits follow-up

Verified on 2026-12-16 with [machine tests](../../test/integration/machine.test.ts). The suite discovery case selected stable-ID guidance, the generated scoped skill matched the example candidate and the paired result was eligible. Scheduling the comparison preserved the active digest. [ADR 0013](../adr/0013-generation.md) limits this result to the tested builder.

## Exit criteria

Implemented on 2026-12-16. The [walkthrough](../../README.md#compare-builder-behavior) compares two imports with a single skill edit. The [suite profile](../specs/04-factory.md#offline-benchmark-suites) defines a pinned offline Node builder. [ADR 0008](../adr/0008-experiments.md) explains the scope of the result. The CLI retains the comparison manifest, trial outcomes and per-task report. Improve displays results and can cancel an experiment. Activation remains disabled.

## Verification

```sh
npm run typecheck
npm test -- test/live/panel-native.ts
npm test -- test/live/quality-live.ts test/live/panel-desktop.ts test/live/panel-live.ts test/live/delivery-live.ts test/live/core.ts
npm test -- test/live/panel-desktop.ts
git diff --check
```

- The [benchmark tests](../../test/integration/benchmark.test.ts) exercise two cases, two arms and two repeats. The generated Git tree is `2ad4adf8db9107d90ca9e79ba4d4fe65596b0e56`. Each demo creates its own timestamped commit. The tests check the exact commit and module digests even after dirtying the checkout and deleting the original factory directories. Baseline acceptance was 0/2 and candidate acceptance was 2/2 with no check regressions and $0 model cost.
- The suite rejects missing or changed resources and task overlap, including an existing delivery with a matching bug ID. An injected regression blocks a candidate that improves acceptance. Incomplete, mixed and exploratory results stay ineligible. The cancellation test runs two experiments simultaneously and cancels one via the panel bridge. The other stays running until separately canceled. Backup and restore preserve the full report.
- The [native panel check](../../test/live/panel-native.ts) passed with a running comparison and a missing pair in a temporary Desktop home. The native checker and live Desktop installer each timed out once under concurrent load. Both passed on separate reruns. The live Desktop rerun passed all 98 tests and retained tree `c94014a41d2e24d6a100b1a405728d37959986fe`. All other live integration checks passed in the combined run. Installation in the personal Desktop home was blocked by filesystem permissions.

Continue with [09 Approve and undo a local revision](../plans/09-activate.md).
