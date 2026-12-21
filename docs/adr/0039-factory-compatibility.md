# 0039 Separate portable definitions from executable plans

Accepted on 2026-12-21 for [phase 36](../plans/36-compatibility.md). Extends [ADR 0003](0003-open-factory.md) and [ADR 0022](0022-factory-editor.md).

## Context

A single resolver rejected the entire automations directory before parsing its contents. It could also omit an import and return the digest of the remaining factory. Two upstream commits carry the same version label but different inheritance rules.

## Decision

Pin the upstream commit and hashes as well as the version. Discover recognized files before validating their declarations. Resolve local references separately from compiling a delivery plan. Share the verified schemas and resource paths with Desktop.

Store a blocked import as an immutable inspection snapshot with file digests and diagnostics. It has no executable graph or adapters. Source can open the snapshot and save a private draft. Binding, review, preflight, benchmarking and delivery require a complete executable plan. Never run a subset by dropping a declaration. Preview and validation have no authority to fetch dependencies or launch anything.

Keep previous manifests under their original hashes. Resolve new imports and edited drafts against the new pin. Require the existing owner review for changes to future runs. A schema update alone cannot rewrite an active generation.

## Consequences

The first release conservatively blocks the whole factory when a required adapter is unavailable, including a tree containing a disabled automation. Capability-specific execution belongs to later phases. The CLI reports validity and executability separately. Consumers that intend to run a factory must check both and still pass machine preflight.

See [the compatibility matrix](../specs/04-factory.md#cfg-1-supported-profile) and [the panel contract](../specs/03-storage.md#panel-bridge).

[ADR 0043](0043-automation-definitions.md) supersedes the blanket block for automation definitions. Other capability checks remain in effect.
