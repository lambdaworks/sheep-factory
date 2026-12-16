# ADR 0011. Review a local starter before binding

Accepted on 2026-12-16 for the setup portion of iteration 10.

## Context

An unbound checkout has no production recommendations to investigate. The previous Improve screen reported the missing revision but gave the owner no direct way to create one.

## Decision

Offer a Node starter, an existing factory import and two synthetic replays in Improve. Save editable starter files in a fresh private directory outside the checkout. Use the [existing importer](0003-open-factory.md) for both creation and import. Preview the resulting revision in Blueprint and require an explicit first binding. Keep [owner approval and undo](0009-activation.md) for subsequent changes.

## Alternatives considered

Automatically binding a default factory would choose a model and delivery policy before review. Writing a starter directly into the checkout could mix configuration with pending project changes.

## Consequences

Setup can run without Codex credentials. The owner can inspect and edit the source directory, then import it again. Saved revisions keep the original bytes. The demo cannot generate production evidence or authorize a change.

## Affected specifications

[Panel](../specs/01-product.md) · [Command contract](../specs/03-storage.md) · [Factory profile](../specs/04-factory.md)
