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

- [ ] Run the A, B, C sequence in REV-3 and verify pinned revisions 1, 2, 1.
- [ ] Race approval and rejection. Crash before and after the transaction. Assert one coherent outcome.
- [ ] Reject a missing artifact, stale base, changed protocol and unauthorized target. Test undo against a newer generation.

## Exit criteria

A complete local improvement loop with an audit trail. An owner can revert to the previous usable revision without changing existing runs.

Continue with [10 Separate project histories](../plans/10-projects.md).
