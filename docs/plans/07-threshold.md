# Iteration 07. Investigate a threshold change

[Documentation](../README.md) · Requires [06 Measure real owner outcomes](../plans/06-quality.md)

Show exactly which decisions a proposed threshold would change.

## Scope

[Product and panel](../specs/01-product.md) · [Shadow scoring and quality metrics](../specs/06-quality.md) · [Proposals and replay](../specs/07-improvement.md)

Requirements cover UI-2, QA-2, QA-3, IMP-1, IMP-2, IMP-3, IMP-4.

[ADR 0001](../adr/0001-desktop.md) · [ADR 0006](../adr/0006-gates.md) · [ADR 0007](../adr/0007-shadow.md) · [ADR 0008](../adr/0008-experiments.md) · [ADR 0009](../adr/0009-activation.md)

## Implementation order

1. Port the synthetic replay into deterministic fixtures. Keep the original script as a reference.
2. Group distinct failures and emit deduplicated patterns with denominators. Add manual investigation.
3. Generate a bounded threshold diff against the pinned revision. Validate the candidate.
4. Freeze a comparison protocol and apply both thresholds to held-out scores. Preserve the changed case IDs.
5. Build Improve with evidence, regressions, rejection and suppression. Keep activation disabled.

## Acceptance checks

- [ ] Run node experiments/shadow.mjs at the repository root. Reproduce both results in the comparison engine.
- [ ] Count ten retries of one task as one observation. Exclude overlapping discovery cases.
- [ ] Confirm nine pairs cannot meet a twenty-pair protocol. Reject the draft and repeat discovery.

## Exit criteria

A read-only improvement report with a reproducible decision table. Remove the experiment without affecting the active policy.

Continue with [08 Compare behavior on pinned tasks](../plans/08-benchmarks.md).
