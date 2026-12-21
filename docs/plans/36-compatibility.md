# 36 Pin the specification and separate validation from execution

**Proposed · Awaiting review** · [Alignment review](../open-factory-alignment.md) · Follows [35 Visual verification](35-visual-verification.md)

Distinguish invalid definitions, unresolved references and unavailable runtime capabilities.

[Factory compatibility](../specs/04-factory.md) · [Profile decision](../adr/0003-open-factory.md) · [Upstream rules](https://github.com/warpdotdev/open-factory-spec/blob/main/SPEC.md)

## Decision for review

How should existing 0.2.0 snapshots behave when the upstream schemas change under the same version? Keep the original evidence readable and require explicit review before adopting a newly resolved revision.

## Scope

Compare the [pin](../../vendor/open-factory/0.2.0/pin.json) with a specific upstream commit. Record schema and semantic differences, license and checksums. Share the selected rules between CLI, editor and preflight. Publish a support matrix for reading, editing and executing each resource.

Separate syntax and schema errors from cross-file resolution and local execution restrictions. Identify imported resources now. Defer fetching them to phase 45. No provider calls or worker launches during validation.

## Acceptance checks

- [ ] Test the existing reminders tree and fixtures for changed defaults, duplicate keys, unresolved imports, an unsupported runner and an unknown schema version.
- [ ] Adding an import that selects an automation can never succeed as the unchanged complete revision. Report the source and missing capability.
- [ ] A valid but locally unsupported declaration survives inspection. A required capability that cannot be enforced blocks launch. Invalid syntax points to the file and field.
- [ ] Verify existing pinned evidence still opens and check the new bundle against the recorded hashes offline.

## Verification

Extend [factory](../../test/integration/factory.test.ts) and [editor schema](../../src/panel/schema-check.test.ts) tests. Run `npm run build:mod-check` when the bundle changes, include the generated `mod/check.js` and run `npm run verify`.

Next proposed phase · [37 Discover and create a factory in the repository](37-factory-root.md)
