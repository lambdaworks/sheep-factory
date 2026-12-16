# Iteration 16. Review a factory change

[Documentation](../README.md) · Requires [15 Review a delivery attempt](15-review.md) · [ADR 0017](../adr/0017-change-review.md)

## Scope

[Improve](../specs/01-product.md#ui-4-improve) · [Discovery and replay](../specs/07-improvement.md) · [Quality](../specs/06-quality.md#desktop-drill-down) · [Panel bridge](../specs/03-storage.md#panel-bridge)

Give each change a single place to inspect the edit, review the comparison and follow production results. Preserve the existing protocol, local approval and undo rules. Benchmark execution remains a CLI operation.

## Implementation order

1. Group suggestions by readiness and owner decision. Show the active shadow threshold and how many reviewed production tasks have usable evidence.
2. Link threshold replays and offline builder experiments to the same detail view used by Work. Keep the exact replay selected while navigating evidence.
3. Make the proposed edit, paired results, protocol and rollback target inspectable. Keep current owner actions visible while scrolling.
4. Connect the base or approved revision to Quality. Show the observation window and alerts on approved changes. Preserve the standalone Quality filters and metric drill-down.

## Acceptance checks

- [x] [Suggestions](../images/16-suggestions.png) and Work agree on eligible comparisons. Demo outcomes contribute no production discovery tasks.
- [x] An instruction appended to a builder skill appears above the [offline results](../images/16-change.png). Complete source text and per-case results remain available.
- [x] A running benchmark can be canceled. Old replays, missing evidence and completed owner decisions cannot authorize approval.
- [x] Rejection requires a reason. A refresh of the same comparison preserves the draft. A change of comparison clears it.
- [x] [Quality](../images/16-quality.png) distinguishes missing values from zero. Back returns from an individual delivery to its report and then to the selected comparison.
- [x] Approval in the offline records example changes only that checkout's active factory. Production follow-up starts pending. A later undo leaves the original comparison readable.

## Verification

Run the two graphical checks separately on macOS.

```sh
npm run check
npm test -- test/live/panel-native.ts test/live/panel-live.ts
npm test -- test/live/panel-desktop.ts
```

The Desktop walkthrough uses private app storage and disposable reminders and records checkouts. It checks both sides of a two-task builder comparison, opens production Quality from the result, returns to the comparison and approves it. The CLI verifies that the active revision matches the tested candidate. No paid model calls are involved.

On 2026-12-16, formatting, lint and type checks passed. The native and Core checks passed 124 tests. The Desktop walkthrough passed 123 tests. Both counts include the same 122 offline tests. The records comparison produced two wins and no losses. Production follow-up was pending with no production deliveries.
