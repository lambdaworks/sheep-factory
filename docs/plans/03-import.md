# Iteration 03. Validate and snapshot a factory

[Documentation](../README.md) · Requires [02 Persist runs and decisions](../plans/02-store.md)

Explain why a local factory can or cannot run before starting any agent.

## Scope

[Data and command contracts](../specs/03-storage.md) · [Factory configuration and compatibility](../specs/04-factory.md) · [Activation and rollback](../specs/08-revisions.md)

Requirements cover CFG-1, CFG-2, CFG-3, REV-1, DATA-1.

[ADR 0002](../adr/0002-storage.md) · [ADR 0003](../adr/0003-open-factory.md) · [ADR 0004](../adr/0004-execution.md) · [ADR 0005](../adr/0005-trust.md) · [ADR 0006](../adr/0006-gates.md) · [ADR 0009](../adr/0009-activation.md)

## Implementation order

1. Pin the upstream 0.2.0 commit and schema bundle. Store checksums, license and a complete example tree.
2. Implement safe file discovery, YAML parsing, Markdown frontmatter and schema diagnostics.
3. Resolve defaults, skill precedence and graph references. Validate the supported delivery topology and machine capabilities.
4. Add a project binding, immutable manifests and initial revision selection. Implement CLI validation and resolved graph output.
5. Build negative fixtures for each unsupported capability and invalid reference.

## Acceptance checks

- [ ] Validate the example without network access. Hash the same inputs in two different directories and compare digests.
- [ ] Reject a missing foreman, forbidden spawn rule, unreachable end, escaping prompt, unsupported hook and unenforceable network policy before dispatch.
- [ ] Edit a prompt after import. Confirm the pinned snapshot remains unchanged.

## Exit criteria

An offline import and validation demo. Keep rejected trees unbound and preserve the prior active revision.

Continue with [04 Deliver one local patch through the CLI](../plans/04-delivery.md).
