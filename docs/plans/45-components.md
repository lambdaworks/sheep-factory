# 45 Resolve shared components and imports

**Implemented · Local Git profile · 2026-12-22** · [Alignment review](../open-factory-alignment.md) · Follows [44 Enforce runner and hook requirements](44-runners.md)

Resolve selected components reproducibly and explain every unresolved reference.

[Compatibility](../specs/04-factory.md) · [Upstream shared components](https://github.com/warpdotdev/open-factory-spec/blob/main/SPEC.md#41-shared-factory-components)

## Decision

[ADR 0050](../adr/0050-shared-components.md) requires an explicit mapping from each repository identity to an owner-selected local checkout or mirror. Branches are read only during a new import or explicit check for updates. [Supported inheritance](../specs/04-factory.md#shared-components) stays within the local execution profile.

## Scope

Resolve Git imports, aliases, selectors and supported inheritance into a complete tree. Track source identity, selected commit and content digests with the revision. Keep local overrides distinct from imported definitions. Validate the expanded graph, defaults and effective permissions again.

Provide explicit diagnostics for unavailable hosted components. Keep historical runs independent of network access and later upstream changes.

## Acceptance checks

- [x] Resolve an imported automation with inherited triggers and a worker with a local override. Show origin and effective values in the editor.
- [x] Reject reserved aliases, missing exports, conflicting identities, cyclic inheritance and paths outside the selected source.
- [x] Move a source branch after activation. Old evidence remains reproducible offline. Refresh exposes the new commit and requires review.
- [x] Verify denied fetches and missing objects cannot silently remove components or expand trusted execution.

## Verification

[Integration tests](../../test/integration/components.test.ts) use temporary Git repositories to exercise addition, preview, offline editing, initial activation, stale preview rejection, branch movement, review, permission checks, missing objects and the Phase 36 omission case.

[Native captures](../../test/support/capture-imports.js) exercise six states in the isolated Desktop suite. Compare with page 14, C01–C06 in [the Pencil file](../design.pen).

Next proposed phase · [46 Expand scorer targets and benchmark variants](46-evaluation.md)
