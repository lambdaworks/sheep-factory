# ADR 0018. Inspect stage sources from the selected revision

Accepted on 2026-12-16. Extends [ADR 0003](0003-open-factory.md) and [ADR 0009](0009-activation.md).

## Context

The resolved manifest contains the effective stage prompts and skills. Resolution replaces a prompt reference with its text. Displaying the original source alongside the worker requires recovering that reference. A worker can also override a shared skill with the same name. The original import directory can change or disappear.

## Decision

Build Blueprint from the verified revision. Recover prompt references from its stored `factory.yaml` only when inspecting a blueprint. Use the resolved worker's file, harness and skill map. A source request selects a file by revision and manifest index. Check the project, revision, returned path and current selection before displaying the response.

Keep the revision selector in Revisions. Inspecting a stored revision never switches the active binding. Offer binding only in a confirmed, unbound checkout with a validated revision. Approval and undo continue to use the existing decision requests.

## Consequences

Existing revision hashes and check identities remain valid. Explicit blueprint inspection parses one additional YAML document. A reader can compare a worker override with the shared source using the full file list. Changing revisions closes the reader. A read failure stays local to that file.

[Panel specification](../specs/01-product.md#ui-5-factory) · [Iteration 17](../plans/17-factory.md)
