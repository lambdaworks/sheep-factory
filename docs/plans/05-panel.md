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

- [ ] Submit the retry task, close the panel during execution and reopen it. Resume the same run.
- [ ] Request rework and accept the next patch. Confirm the first decision remains visible.
- [ ] Double-submit, switch spaces and disconnect the bridge. Verify no duplicate or redirected mutation.

## Exit criteria

A local end-to-end demo in Herdr Desktop and an uninstall procedure that preserves run history. This is the first usable delivery milestone.

Continue with [06 Measure real owner outcomes](../plans/06-quality.md).
