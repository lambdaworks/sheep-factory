# Iteration 23. Edit factory settings visually

[Documentation](../README.md) · Requires [22 Activate and restore](22-manual-activation.md) · [ADR 0024](../adr/0024-visual-editor.md)

## Scope

[Factory panel](../specs/01-product.md#ui-5-factory) · [Visual editing contract](../specs/04-factory.md#cfg-5-visual-editing) · [Panel commands](../specs/03-storage.md#panel-bridge)

## Implementation order

1. Derive the form from the current files. Distinguish inherited settings, explicit overrides and inline or referenced prompts.
2. Translate changed fields and standalone skills into file edits. Reuse validation, draft tokens, comparison and activation.
3. Add native fields to the stage, owner and defaults views. Keep Visual and YAML synchronized as the owner switches views.
4. Exercise conflicting changes, invalid input and inheritance with disposable stores. Verify the native panel at narrow width and capture the Desktop flow.

## Acceptance checks

- [x] Changing the factory defaults keeps inherited settings dynamic. Workers can override model and reasoning independently.
- [x] Stage prompts stay inline or in their original Markdown files. Worker instructions, owner prompt and scorer settings are editable.
- [x] Add or remove a shared skill and override it for one worker. Reject invalid paths and unknown workers.
- [x] Switching views retains file edits. A failed conversion keeps the original draft available for correction.
- [x] Review all changed files before activation. Existing deliveries and the import directory keep their original inputs.

## Verification

Run `npm run check`, `npm test`, `npm run test:live` and `npm run test:desktop` separately. The Desktop exercise saves a [Build draft](../images/23-visual.png), checks the [four-file diff](../images/23-diff.png), activates it and restores the previous revision.

On 2026-12-16 formatting, lint, type checks, 136 offline tests, five live Core checks and two Desktop checks passed. The Desktop exercise retained tree `c94014a41d2e24d6a100b1a405728d37959986fe`. Screenshot review caught an exception while rendering skill actions. The corrected Desktop exercise now fails on render exceptions and passed on repeat. The managed panel installation matched the tested source. No model availability or paid inference check ran.
