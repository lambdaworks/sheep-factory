# Iteration 15. Review a delivery attempt

[Documentation](../README.md) · Requires [14 Review a draft](14-intake.md) · [ADR 0016](../adr/0016-run-review.md)

## Scope

[Decisions and reconnect](../specs/01-product.md#ui-3-decisions-and-reconnect) · [Panel bridge](../specs/03-storage.md#panel-bridge) · [Gate rules](../specs/05-delivery.md#flow-2-gate-rules)

Let the owner read a long patch, inspect checks and act on the current attempt without scrolling to the end. Keep the delivery engine responsible for verifying the evidence and retaining the accepted branch.

## Implementation order

1. Show the pinned revision, acceptance case and stage progress. Check the terminal address and execution identity before offering or opening a live terminal.
2. Open the current patch by file. Summarize additions, deletions and new tests. Keep the original diff available for every candidate.
3. Separate checks and review findings, prior decisions and the recorded timeline. Keep actions in a fixed footer and identify the attempt there.
4. Require a reason for rework or discard. Preserve drafts across refreshes of the same review and clear them when the reviewed evidence changes.

## Acceptance checks

- [x] A narrow panel renders running, review, discard and exhausted states. The recorded timeline remains available without a live terminal.
- [x] The [patch view](../images/15-review.png) identifies the attempt and file count separately. Ambiguous file boundaries fall back to the complete diff.
- [x] Verify a 450-line deletion, mixed edits, hunk ranges and neutral file headers. Both file and full diff views retain colors. Unrecognized patches display their original text.
- [x] Check that long test logs expand with the page and display markup literally. Keep one scrollbar in each review tab.
- [x] Show **Tests failed** in the fixed footer when the suite fails even if the reviewer found no blocking issues. Link to **Checks & review**.
- [x] The check summary distinguishes a reproduced failure from a failed candidate suite. Blocking findings remain visible above the patch.
- [x] The [rework form](../images/15-feedback.png) keeps the current attempt visible. Empty reasons, pending submissions, offline state and stale reviews prevent submission.
- [x] Earlier decisions show no current decision buttons. An exhausted run offers only discard.
- [x] Reopening a delivery, requesting rework and accepting the second attempt retains only the second tree on a local branch. The original checkout stays unchanged.

## Verification

Run the Desktop and Core exercises separately in a graphical macOS session.

```sh
npm run check
npm test -- test/live/panel-desktop.ts
npm test -- test/live/panel-native.ts test/live/panel-live.ts
```

On 2026-12-16, formatting, lint and type checks passed. The Desktop walkthrough passed 121 tests. The native and Core checks passed 122 tests. Both totals include the same 120 offline tests.

Both exercises used disposable checkouts and deterministic workers. They retained tree `c94014a41d2e24d6a100b1a405728d37959986fe`. The Desktop walkthrough used a private installation and made no paid model requests.
