# Iteration 09. Approve and undo a local revision

[Documentation](../README.md) · Requires [08 Compare behavior on pinned tasks](../plans/08-benchmarks.md)

Let the owner change future runs and verify that rollback works.

## Scope

[Product and panel](../specs/01-product.md) · [Data and command contracts](../specs/03-storage.md) · [Proposals and replay](../specs/07-improvement.md) · [Activation and rollback](../specs/08-revisions.md)

Requirements cover UI-3, DATA-2, IMP-4, REV-1, REV-2, REV-3.

[ADR 0001](../adr/0001-desktop.md) · [ADR 0002](../adr/0002-storage.md) · [ADR 0004](../adr/0004-execution.md) · [ADR 0005](../adr/0005-trust.md) · [ADR 0006](../adr/0006-gates.md) · [ADR 0007](../adr/0007-shadow.md) · [ADR 0008](../adr/0008-experiments.md) · [ADR 0009](../adr/0009-activation.md)

## Implementation order

1. Add immutable activation history, active generation checks and transactional approval receipts.
2. Bind the owner decision to the exact diff, comparison and base. Recheck allowed targets and eligibility.
3. Expose approval, stale conflict, rejection history and undo in the panel.
4. Pin queued runs at creation. Track post-activation cohorts against the approved limits.
5. Add regression alerts and keep undo available while observing future results.

## Acceptance checks

- [x] Run the A, B, C sequence in REV-3 and verify pinned revisions 1, 2, 1.
- [x] Race approval and rejection. Crash before and after the transaction. Assert one coherent outcome.
- [x] Reject a missing artifact, stale base, changed protocol and unauthorized target. Test undo against a newer generation.

## Exit criteria

Implemented on 2026-12-16. The [owner walkthrough](../../README.md#approve-and-undo-a-local-change) covers review, approval, observation and undo. [ADR 0009](../adr/0009-activation.md) records the decision. The CLI and panel use the same transaction for an approval or undo. All experiments and deliveries keep their original evidence.

## Verification

```sh
npm run typecheck
npm test -- test/live/quality-live.ts test/live/panel-desktop.ts test/live/panel-native.ts test/live/panel-live.ts test/live/delivery-live.ts test/live/core.ts
npm test -- test/live/panel-desktop.ts
git diff --check
```

- [Project tests](../../test/integration/improve-project.test.ts) queued deliveries on revisions 1, 2 and 1 across generations 1, 2 and 3. They replayed receipts after undo, checked an unavailable prior snapshot, paused dispatch with missing evidence, and verified follow-up alerts for an extra good hold. A competing CLI approval and panel rejection produced one winner. Process exits during receipt insertion and immediately after commit verified rollback and safe retry. Backup and restore retained the history.
- [Benchmark tests](../../test/integration/benchmark.test.ts) approved the exact offline instruction comparison through JSON, restored the prior revision, retried the approval without switching again and separately verified rejection on a restored copy. The dirty checkout stayed intact.
- The [native panel check](../../test/live/panel-native.ts) renders approval, undo and regression states in a private Desktop home. The [live Desktop exercise](../../test/live/panel-desktop.ts) retained tree `c94014a41d2e24d6a100b1a405728d37959986fe`. All 109 checks passed across the verification runs. A combined rerun timed out opening the Desktop fixture before delivery launch. The separate Desktop rerun passed all 103 checks. The personal panel installation requires filesystem access outside the workspace.

Continue with [10 Separate project histories](../plans/10-projects.md).
