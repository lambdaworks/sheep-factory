# ADR 0026. Edit the factory in place and save private drafts automatically

Accepted on 2026-12-16. Extends [ADR 0022](0022-factory-editor.md), [ADR 0023](0023-manual-activation.md) and [ADR 0024](0024-visual-editor.md).

## Context

The factory preview and editor presented the same stages twice. Owners had to find a second screen and decide when to save and validate. Automatically replacing a form on every validation reply would also interrupt typing.

## Decision

Open the editable Workflow view for the current factory and during initial setup. Resume any private draft for the checkout. Keep explicit revision inspections read-only. Use the same draft in Workflow and Source files. Keep both views and History visible above the scrolling content. The name Source files covers YAML configuration and Markdown instructions. Show the configured worker beside each stage so the owner can find the right settings before opening it.

Save after a pause in typing. Serialize requests per draft and compare the content sent with the current controls before displaying validation results. Keep the controls mounted when a save completes. Use the draft token to detect concurrent writers and a request receipt for exact retries. A validated form becomes file edits. If conversion fails, store the unfinished fields and skill changes alongside the underlying file edits so reopening can recover the invalid input. A draft with all changes reverted clears automatically.

Group the Source files sidebar and revision file list by definition type. Keep local skills with their worker. Preserve the original paths, source indices and editor objects when ordering the list so selection, diagnostics, reverts and saved edits still refer to the same file.

## Consequences

A save changes only local draft storage. Binding, activation, restoration and discard still require explicit actions. A closed panel can lose a last keystroke if it closes before the save completes. The footer shows progress and failures. An unfinished form must be corrected before conversion to YAML. Invalid YAML remains editable with a diagnostic. An older draft stays tied to its original revision and must be compared against the current active factory.

[Iteration 25](../plans/25-inline-factory-editing.md) · [Panel contract](../specs/01-product.md#ui-5-factory)
