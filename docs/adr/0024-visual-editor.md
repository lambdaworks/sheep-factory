# ADR 0024. Use one file draft for Visual and YAML

Accepted on 2026-12-16. Extends [ADR 0022](0022-factory-editor.md) and [ADR 0023](0023-manual-activation.md).

## Context

A stage can inherit a model, override reasoning, use a prompt file and override a shared skill. Editing the effective values alone could freeze defaults into each worker or replace file references with inline text.

## Decision

Build Visual from the validated private draft. Read inheritance and prompt locations from the source files. Apply only changed fields to the YAML document, Markdown frontmatter or body that owns them. Resolve the resulting files again before returning them to the panel. Keep file edits as the sole saved draft format. Require the existing review and activation flow.

Extend the existing-path rule for standalone skills. Construct the path from a checked name and shared scope or a known worker. Represent removal with null content. Validate paths again in the file editor service, including requests that bypass Visual. Keep other new resources in the directory import workflow.

## Consequences

The two views share conflict checks, save receipts, diffs and rollback. Invalid YAML can still be saved and repaired in the file editor. Invalid form values stay in the form until corrected or discarded. Updating YAML can change formatting in the edited document. Owners review the actual file diff. Model IDs are entered manually and configuration validation makes no inference request.

[Iteration 23](../plans/23-visual-editor.md) · [Visual editing contract](../specs/04-factory.md#cfg-5-visual-editing)
