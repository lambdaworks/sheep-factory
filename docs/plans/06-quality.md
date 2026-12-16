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

- [x] Reproduce the six-pair QA-3 example and add a late seventh score.
- [x] Test retries, canceled tasks, unknown labels, zero denominators, missing costs and a later revert.
- [x] Inspect panel and CLI responses before the decision. Confirm neither leaks the prediction.

## Exit criteria

Implemented on 2026-12-16. The [Quality walkthrough](../../README.md#inspect-quality) covers evidence filters, owner reasons, corrections, costs and opt-in scoring. [ADR 0007](../adr/0007-shadow.md) records the blinding and retry rules.

## Verification

```sh
npm run typecheck
npm test -- test/live/quality-live.ts test/live/panel-desktop.ts test/live/panel-native.ts test/live/panel-live.ts test/live/delivery-live.ts test/live/core.ts
```

Type checking and all 89 tests passed.

- The [QA tests](../../src/quality/report.test.ts) reproduce precision 2/3, agreement 4/6 and coverage 6/7 after a late result. They cover unavailable ratios and incomplete costs.
- [Delivery tests](../../test/integration/delivery.test.ts) cover a failed builder followed by a linked replacement, late arrival, duplicate receipts, missing prediction storage, independent disablement and a later revert.
- The [live bridge](../../test/live/panel-live.ts) checks CLI and panel responses before the first decision and compares their reports after rework and acceptance. The [Desktop test](../../test/live/panel-desktop.ts) opens Quality in a temporary Desktop home and checks the Demo cohort after accepting the second patch. Its retained tree is `c94014a41d2e24d6a100b1a405728d37959986fe`.
- [Background scoring](../../test/live/quality-live.ts) runs a compiled stand-in through real Herdr Core and the Codex sandbox. It verifies one scoring claim, checks the rubric and diff, and excludes the private owner reason. The separate [live provider exercise](../../test/live/codex-live.ts) passed on 2026-12-16. The background model returned a valid task score after the synthetic patch was discarded.

Continue with [07 Investigate a threshold change](../plans/07-threshold.md).
