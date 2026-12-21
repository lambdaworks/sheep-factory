# 36 Pin the specification and separate validation from execution

**Implemented · 2026-12-21** · [Alignment review](../open-factory-alignment.md) · Follows [35 Visual verification](35-visual-verification.md)

Distinguish invalid definitions, unresolved references and unavailable runtime capabilities.

[Factory compatibility](../specs/04-factory.md) · [Profile decision](../adr/0003-open-factory.md) · [Upstream rules](https://github.com/warpdotdev/open-factory-spec/blob/131a6e04ef01c287967a0470a55a9cf48b05b907/SPEC.md)

## Decision

[ADR 0039](../adr/0039-factory-compatibility.md) keeps the original evidence readable. Existing bindings retain their revision and generation. Importing the same files with the new pin creates a distinct candidate for review.

## Scope

The [pin](../../vendor/open-factory/0.2.0/pin.json) moved from `b1eb020` to `131a6e0`. Both declare 0.2.0. The new bundle adds component exports, imports and settings. Automation, common, factory, runner and scorer schemas changed. The four other schemas and MIT license are unchanged. The runtime and Desktop build check SHA-256 hashes offline.

Worker defaults can omit the model and harness when individual workers supply them. The deprecated `agentDefaults` spelling produces a warning. Scorers resolve their own defaults. The [support matrix](../specs/04-factory.md#cfg-1-supported-profile) describes what the CLI and Desktop can inspect, edit and execute.

Separate syntax and schema errors from cross-file resolution and local execution restrictions. Identify imported resources now. Defer fetching them to phase 45. No provider calls or worker launches during validation.

## Acceptance checks

- [x] Test the existing reminders tree and fixtures for changed defaults, duplicate keys, unresolved imports, an unsupported runner and an unknown schema version.
- [x] Adding an import that selects an automation can never succeed as the unchanged complete revision. Report the source and missing capability.
- [x] A valid but locally unsupported declaration survives inspection. A required capability that cannot be enforced blocks launch. Invalid syntax points to the file and field.
- [x] Verify existing pinned evidence still opens and check the new bundle against the recorded hashes offline.

## Verification

The [compatibility suite](../../test/integration/compatibility.test.ts) reopens the reminders revision `8dfac6d86c81` after importing the new candidate `58d69580ca80`. It checks source preservation, diagnostics, reference resolution and launch restrictions. The [editor tests](../../src/panel/schema-check.test.ts) check single-file validation.

Compared all twelve schemas and the license byte for byte with the pinned upstream tree. Regenerated `mod/check.js` with `npm run build:mod-check`. In an isolated checkout, `npm run verify` passed all 208 offline tests and `npm run test:desktop` passed all eight native tests with a private Desktop home.

Next proposed phase · [37 Discover and create a factory in the repository](37-factory-root.md)
