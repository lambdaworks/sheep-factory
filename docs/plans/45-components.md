# 45 Resolve shared components and imports

**Proposed · Awaiting review** · [Alignment review](../open-factory-alignment.md) · Follows [44 Enforce runner and hook requirements](44-runners.md)

Resolve selected components reproducibly and explain every unresolved reference.

[Compatibility](../specs/04-factory.md) · [Upstream shared components](https://github.com/warpdotdev/open-factory-spec/blob/main/SPEC.md#41-shared-factory-components)

## Decision for review

Which sources may the owner authorize, and when may a moving reference refresh? Propose explicit refresh with a reviewed difference for each changed resolution.

## Scope

Resolve Git imports, aliases, selectors and supported inheritance into a complete tree. Track source identity, selected commit and content digests with the revision. Keep local overrides distinct from imported definitions. Validate the expanded graph, defaults and effective permissions again.

Provide explicit diagnostics for unavailable hosted components. Keep historical runs independent of network access and later upstream changes.

## Acceptance checks

- [ ] Resolve an imported automation with inherited triggers and a worker with a local override. Show origin and effective values in the editor.
- [ ] Reject reserved aliases, missing exports, conflicting identities, cyclic inheritance and paths outside the selected source.
- [ ] Move a source branch after activation. Old evidence remains reproducible offline. Refresh exposes the new commit and requires review.
- [ ] Verify denied fetches and missing objects cannot silently remove components or expand trusted execution.

## Verification

Create offline Git fixtures with multiple commits. Extend [factory](../../test/integration/factory.test.ts), [editor](../../test/integration/editor.test.ts) and [activation](../../test/integration/improve-project.test.ts) tests. Include the silent omission case from phase 36.

Next proposed phase · [46 Expand scorer targets and benchmark variants](46-evaluation.md)
