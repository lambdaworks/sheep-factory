# Iteration 06. Measure real owner outcomes

[Documentation](../README.md) · Requires [05 Review work inside Herdr](../plans/05-panel.md)

Display meaningful first-pass and shadow metrics with inspectable denominators.

## Scope

[Product and panel](../specs/01-product.md) · [Data and command contracts](../specs/03-storage.md) · [Factory configuration and compatibility](../specs/04-factory.md) · [Shadow scoring and quality metrics](../specs/06-quality.md)

Requirements cover UI-2, DATA-3, CFG-1, QA-1, QA-2, QA-3.

[ADR 0001](../adr/0001-desktop.md) · [ADR 0002](../adr/0002-storage.md) · [ADR 0003](../adr/0003-open-factory.md) · [ADR 0004](../adr/0004-execution.md) · [ADR 0005](../adr/0005-trust.md) · [ADR 0006](../adr/0006-gates.md) · [ADR 0007](../adr/0007-shadow.md) · [ADR 0008](../adr/0008-experiments.md)

## Implementation order

1. Add score, outcome and correction events. Validate a task scorer and separate scorer defaults.
2. Create a blinded candidate evaluator with a fixed rubric and sample key. Persist predictions before owner action.
3. Add reason capture to owner decisions. Record the score timing and reveal it only after the gate closes.
4. Run the task scorer on completed work. Guard cost and time without delaying the delivery path.
5. Build Quality filters, cohort counts, coverage gaps and links to exact evidence.

## Acceptance checks

- [ ] Reproduce the six-pair QA-3 example and add a late seventh score.
- [ ] Test retries, canceled tasks, unknown labels, zero denominators, missing costs and a later revert.
- [ ] Inspect panel and CLI responses before the decision. Confirm neither leaks the prediction.

## Exit criteria

A Quality view backed by auditable events. Disable scoring independently if the evaluator fails. Keep delivery and owner labels available.

Continue with [07 Investigate a threshold change](../plans/07-threshold.md).
