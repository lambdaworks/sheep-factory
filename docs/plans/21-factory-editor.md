# Iteration 21. Edit and validate factory files

[Documentation](../README.md) · Requires [20 File permissions](20-file-permissions.md) · [ADR 0022](../adr/0022-factory-editor.md)

## Scope

[Factory UI](../specs/01-product.md#ui-5-factory) · [Draft validation](../specs/04-factory.md#cfg-4-editing-a-snapshot) · [Panel requests](../specs/03-storage.md#panel-bridge)

## Implementation order

1. Load pinned resources and expose editable YAML and Markdown files. Keep the import folder and active objects immutable.
2. Store one draft per project. Check the saved token on save and discard. Require confirmation to discard.
3. Add the file navigator, editor, validation results and error links. Keep the editor available through Visual, YAML and individual source views.
4. Validate the complete snapshot, including untouched resources and effective worker defaults.

## Acceptance checks

- [x] An invalid draft survives reopening. Stale saves and discards fail.
- [x] An unknown path or traversal cannot edit a file outside the pinned list.
- [x] Errors identify the relevant file and line for invalid references, inherited settings and workflow transitions.
- [x] Saving and checking a draft leave the active generation unchanged.

## Verification

Run `npm run check`, `npm test` and `npm run test:desktop`. The isolated Desktop exercise introduces a bad attempt count, corrects it, changes the reasoning level and saves through ⌘S. The narrow check renders an editor with a validation error. [Editor screenshot](../images/21-editor.png).

On 2026-12-16 the final run passed formatting, lint, type checks, all 132 offline tests and both Desktop checks. The installed panel matched the checked source. The walkthrough used a disposable starter and made no paid model call.
