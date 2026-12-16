# Iteration 05. Review work inside Herdr

[Documentation](../README.md) · Requires [04 Deliver one local patch through the CLI](../plans/04-delivery.md)

Submit, inspect and decide a run without leaving the native panel.

## Scope

[Product and panel](../specs/01-product.md) · [Core execution and recovery](../specs/02-runtime.md) · [Data and command contracts](../specs/03-storage.md) · [Delivery and owner review](../specs/05-delivery.md)

Requirements cover UI-1, UI-2, UI-3, RUN-2, DATA-2, FLOW-2.

[ADR 0001](../adr/0001-desktop.md) · [ADR 0002](../adr/0002-storage.md) · [ADR 0004](../adr/0004-execution.md) · [ADR 0005](../adr/0005-trust.md) · [ADR 0006](../adr/0006-gates.md) · [ADR 0007](../adr/0007-shadow.md)

## Implementation order

1. Build a native mod with a structured bridge to the CLI. Add a reversible local installation procedure.
2. Bind the current project explicitly. Show the resolved Blueprint and intake form with launch constraints.
3. Build Inbox and Runs with timeline, evidence, diff and terminal links. Add pending, empty and offline states.
4. Implement version-bound decisions, cancellation and conflict recovery. Refresh after every mutation.
5. Add panel fixtures for long filenames, narrow layouts, keyboard operation, missing terminals and stale data.

## Acceptance checks

- [x] Submit the retry task, close the panel during execution and reopen it. Resume the same run.
- [x] Request rework and accept the next patch. Confirm the first decision remains visible.
- [x] Double-submit, switch spaces and disconnect the bridge. Verify no duplicate or redirected mutation.

## Exit criteria

Verified on 2026-12-16 with Herdr Desktop 0.1.21, Herdr Core 0.1.23 and Node 26.8.1 on macOS. The [walkthrough](../../README.md#install-the-desktop-panel) covers installation, example delivery and removal. The [review screenshot](../images/05-review.png) comes from the real Desktop overlay.

## Verification

```sh
npm run typecheck
npm test -- test/live/core.ts test/live/delivery-live.ts test/live/panel-live.ts test/live/panel-native.ts test/live/panel-desktop.ts
```

Type checking and all 69 tests passed.

- The [Desktop test](../../test/live/panel-desktop.ts) installed the native mod in a temporary Desktop home. It supplied a fixture folder and scripted owner choices, opened and closed the overlay during delivery, then reopened it to request rework and accept attempt two. The local branch retained tree `c94014a41d2e24d6a100b1a405728d37959986fe`. The checkout stayed on the original commit.
- The [bridge test](../../test/live/panel-live.ts) observed the database while the client was absent. It verified nine dispatches across both attempts, one rework and one acceptance, receipt replay, stale gate rejection and cross-project rejection. It also recovered a queued delivery after a missed wake and canceled its live check.
- [Controller tests](../../test/integration/panel.test.ts) exercise delayed responses, duplicate actions, space changes, validation, offline recovery, focus restoration, keyboard shortcuts and missing terminal identities.
- [Native checks](../../test/live/panel-native.ts) cover the project chooser, Inbox, Blueprint, intake and review with narrow layout fixtures and long paths. They verify installation, update, removal, repeat removal and refusal to overwrite an unrelated mod.

The fixture uses deterministic workers. The model adapter inherits the [iteration 04 limits](04-delivery.md#verification). No personal Desktop layout or installation is required for the automated tests.

Continue with [06 Measure real owner outcomes](../plans/06-quality.md).
