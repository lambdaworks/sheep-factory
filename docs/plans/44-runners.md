# 44 Enforce runner and hook requirements

**Proposed · Awaiting review** · [Alignment review](../open-factory-alignment.md) · Follows [43 Support multiple gates and targeted entry](43-gates.md)

Explain whether a machine can satisfy a factory’s effective execution policies.

[Execution](../specs/02-runtime.md) · [Trust](../adr/0005-trust.md) · [Upstream hook and runner rules](https://github.com/warpdotdev/open-factory-spec/blob/main/SPEC.md)

## Decision for review

Which runner platforms and hook formats can the first adapter actually enforce? Publish a capability table and preserve declarations for other platforms.

## Scope

Resolve runner references, platform settings, worker defaults and overrides. Evaluate repository access, network constraints, credentials and tool permissions before launch. Define supported hook events, source trust, deferred loading and approval behavior. Keep grants and secret values local.

## Acceptance checks

- [ ] Validate runner platform combinations and reject missing references. Distinguish invalid files from valid runners unavailable here.
- [ ] Test inherited hooks, explicit clearing and factory hooks appended in order. A worker cannot remove mandatory factory hooks.
- [ ] Block unenforceable declarations even if a hook is non-strict. Test load failures, deferred checkout, denials, timeouts and unanswered approval requests.
- [ ] Verify secrets stay out of files, diffs and evidence. A declaration cannot grant permission to execute a setup script.

## Verification

Extend [isolation](../../test/integration/isolation.test.ts), [preflight](../../test/integration/preflight.test.ts) and [factory](../../test/integration/factory.test.ts) tests. Demonstrate enforcement on each advertised platform before enabling it.

Next proposed phase · [45 Resolve shared components and imports](45-components.md)
