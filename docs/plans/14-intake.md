# Iteration 14. Set up a factory and review a draft

[Documentation](../README.md) · Requires [13 Organize work and decisions](13-work.md) · [ADR 0015](../adr/0015-review-run.md)

## Scope

[Project and intake](../specs/01-product.md#ui-1-project-and-intake) · [Panel request contract](../specs/03-storage.md#panel-bridge) · [Delivery](../specs/05-delivery.md)

Show the owner enough information to correct a draft before starting work. Keep all existing checkout, adapter, scope, worker and owner checks at submission.

## Implementation order

1. Show the Node starter, existing factory import and synthetic demo as distinct choices. Validate starter settings before saving and require explicit binding in Blueprint.
2. Keep task, acceptance and editable paths visible. Add native multi-file selection, an editable regression test suggestion and optional advanced fields.
3. Check the draft through the private panel bridge. Return normalized paths and the checked launch context. Keep the existing start and schedule requests separate.
4. Make review and confirmation distinct steps. Keep draft values after edits and validation failures. Validate daily occurrences before saving paused.

## Acceptance checks

- [x] [Initial setup](../images/14-setup.png) creates no factory until the owner chooses to save. Invalid attempts or thresholds block creation.
- [x] The picker handles multiple existing files, preserves checkout-relative names and rejects paths outside the checkout. A typed new test can be added without writing files.
- [x] Missing executables, missing credentials, invalid scopes, existing-only tests, stale context and unavailable Core prevent a successful immediate preview.
- [x] Review creates no receipt, worktree, delivery, schedule or worker terminal. The [native preview](../images/14-preview.png) identifies the base, file scope, check plan and worker mode.
- [x] Editing after review requires a fresh review. A daily draft previews the next three UTC times with Core offline.
- [x] A separately confirmed demo delivery survives reopening, rework and local acceptance of its second attempt.

## Verification

Run these separately in a graphical macOS session. The two test commands each include the offline suite.

```sh
npm run check
npm test -- test/live/panel-desktop.ts
npm test -- test/live/panel-native.ts
```

On 2026-12-16, formatting, lint and type checks passed. Both runs passed 119 tests each, including the same 118 offline tests. The Desktop exercise retained tree `c94014a41d2e24d6a100b1a405728d37959986fe`.

The Desktop test uses a disposable reminders checkout and deterministic workers. The panel controller test supplies file picker responses. The preflight tests use simulated credential status and verify the database and worktree list. This iteration sends no paid model requests. A successful credential check does not test model entitlement or network access.
