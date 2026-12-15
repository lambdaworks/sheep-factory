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

- [ ] Use a seeded retry fixture and a separate held-out case. Verify both arms start at identical commits.
- [ ] Reject task leakage, missing task files, altered judges and unpinned references.
- [ ] Inject timeout, budget exhaustion, a failed check and a mixed repeat. Confirm no incomplete comparison is eligible.

## Exit criteria

A reproducible comparison manifest and evidence report. Canceling an experiment stops only its jobs and preserves partial results.

Continue with [09 Approve and undo a local revision](../plans/09-activate.md).
