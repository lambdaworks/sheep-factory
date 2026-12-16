# Iteration 22. Activate and restore reviewed revisions

[Documentation](../README.md) · Requires [21 Factory editor](21-factory-editor.md) · [ADR 0023](../adr/0023-manual-activation.md)

## Scope

[Revision history](../specs/01-product.md#ui-5-factory) · [Manual activation](../specs/08-revisions.md#rev-4-manual-activation-and-restore) · [Commands](../specs/03-storage.md#panel-bridge)

## Implementation order

1. Produce a complete unified diff and candidate digest from frozen input. Prevent activation of unchanged or invalid candidates.
2. Rebuild and verify the comparison in the receipt transaction. Register immutable files and compare the expected generation before switching.
3. Add manual decisions and restore events to history. Offer reviewed switching for imports and previously active revisions.
4. Exercise stale comparisons, lost replies, concurrent edits, migration and rollback in disposable stores.

## Acceptance checks

- [x] Changing reviewed bytes, candidate, comparison or generation invalidates approval. An exact retry returns its original receipt.
- [x] A manual activation leaves a queued delivery pinned to the previous revision.
- [x] A reviewed import preserves a separate saved draft.
- [x] Returning to the original digest increments the generation again and retains both events.
- [x] Earlier decision history survives the schema migration with its immutability rules.

## Verification

Run `npm run check`, `npm test`, `npm run test:live` and `npm run test:desktop` separately. The Desktop exercise checks the [review diff](../images/22-diff.png), activates the edited factory, restores the original at generation three and runs the existing delivery exercise.

On 2026-12-16 all 132 offline tests, five live Core checks and both Desktop tests passed. The Desktop exercise retained tree `c94014a41d2e24d6a100b1a405728d37959986fe`. A native comparison initially detected formatting changes during installation. A complete repeat on stable source passed, and the installed mod matched the tested files.
