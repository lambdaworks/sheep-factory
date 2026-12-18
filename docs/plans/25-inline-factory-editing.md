# Iteration 25. Edit the factory in one place

[Documentation](../README.md) · Requires [24 Model discovery](24-model-discovery.md) · [ADR 0026](../adr/0026-inline-factory-editing.md)

## Scope

[Factory navigation](../specs/01-product.md#ui-5-factory) · [Draft protocol](../specs/03-storage.md#panel-bridge) · [File validation](../specs/04-factory.md#cfg-4-editing-a-snapshot)

## Implementation order

1. Open the editable stage controls directly. Keep source links, checks, routing, imports and read-only revision inspection.
2. Save and validate one private draft for both views. Recover unfinished forms, invalid files and conflicting saves.
3. Replace the extra actions with status, discard and review. Keep the full diff and explicit binding or activation.
4. Verify automatic saving, focus preservation, navigation and restoration in disposable projects.

## Acceptance checks

- [x] Setup and the active factory open directly in [Workflow](../images/factory-workflow.png). The [Source files editor](../images/factory-files.png) uses the same changes.
- [x] Typing through a save keeps the input control and serializes the next save against the returned token.
- [x] Reopening an incomplete form or broken YAML recovers the input and a diagnostic. A corrected draft can be reviewed.
- [x] Identical retries return the original receipt. A stale token fails. Reverting all edits removes the draft.
- [x] A historical revision opens read-only. The [review](../images/25-diff.png) precedes activation and the old factory can be restored.
- [x] [Factory changes](../images/factory-diff.png) use the same colors as run patches for edits and restores. Check file headers, multiple files, added and removed lines, and scrolling with the page.
- [x] Workflow identifies the worker for each stage and shows which sections contain shared settings and scoring. The view switcher remains visible when scrolling.
- [x] The [grouped file list](../images/factory-files.png) puts worker skills beneath their owner and preserves the source index for each file.

## Verification

Run `npm run check`, `npm test`, `npm run test:live` and `npm run test:desktop` separately.

On 2026-12-16 formatting, lint, type checks, 144 offline tests, five live Core checks and two Desktop checks passed. The Desktop exercise retained tree `c94014a41d2e24d6a100b1a405728d37959986fe`. It verified automatic setup and active editing, invalid YAML recovery, visual autosave, diff review and read-only history. The managed installation matched the tested files.
