# 0041 Discover repository factories and recover interrupted creation

Accepted for [phase 37](../plans/37-factory-root.md). Extends [ADR 0040](0040-starter-destination.md).

## Context

A clone has no local binding and may contain several factory definitions. A project without a definition needs a safe way to create its first one.

## Decision

On first setup, offer regular `factory.yaml` files at the checkout root, under `.factory/` and in other tracked folders. Let the owner choose among candidates. Reuse the existing compatibility preview and require a separate activation. Opening a project never grants permission to run a trigger.

For a new starter, require review of the destination and file list before writing. Resolve the written files and compare the result with the reviewed revision before binding. Leave staging and commits to the owner.

## Interruption recovery

Under the receipt writer lock, keep a private journal of newly created directories and file identities. Write each file to an exclusive temporary name in the destination and link its complete contents into place without overwriting an existing name. The filesystem must support hard links.

After a failure or on the next panel read, take the same lock and check for the receipt. A committed receipt keeps the tree. Otherwise remove only owned, unchanged output files and empty directories created by the operation. Preserve user changes and allow the owner to review again. SQLite rolls back any uncommitted binding and draft changes.

## Consequences

Reviewed updates to existing files and external edit detection remain in [phase 38](../plans/38-factory-files.md).
