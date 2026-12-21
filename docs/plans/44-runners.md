# 44 Enforce runner and hook requirements

**Proposed · Awaiting review** · [Alignment review](../open-factory-alignment.md) · Follows [43 Support multiple gates and targeted entry](43-gates.md)

Explain whether a machine can satisfy a factory’s effective execution policies.

[Execution](../specs/02-runtime.md) · [Trust](../adr/0005-trust.md) · [Upstream hook and runner rules](https://github.com/warpdotdev/open-factory-spec/blob/main/SPEC.md)

## Decision for review

Which runner platforms and hook formats can the first adapter actually enforce? Publish a capability table and preserve declarations for other platforms.

## Proposed Desktop flow

See page 13 of [Pencil](../design.pen). R01–R02 show runner definitions in Settings and the selected worker’s effective permissions and hook order. R03 compares the active workflow with a linked Herdr machine. The example capabilities and hook events are proposals pending adapter verification.

Use one machine per run. Before launch, check every worker reachable from the selected entry point, including conditional routes. Keep checks and rework on the same machine. R04 shows automatic placement and queueing when compatible machines are busy. R05 preserves an incompatible manual choice and offers an explicit switch to automatic placement. R06 shows which factory hook denied a write and what happened to the run.

R07 shows how to reach R01 from **Factory → Settings**. Open the **Defaults** dropdown and choose **Runners**. R08 shows the other entry point. Open **Machines** at the bottom of the sidebar, expand a linked machine and select **Compatibility** to open R03 for that checkout.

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
