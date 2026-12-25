# 44 Enforce runner and hook requirements

**Implemented · Native profile · 2026-12-22** · [Alignment review](../open-factory-alignment.md) · Follows [43 Support multiple gates and targeted entry](43-gates.md)

Explain whether a machine can satisfy a factory’s effective execution policies.

[Execution](../specs/02-runtime.md) · [Trust](../adr/0005-trust.md) · [Upstream hook and runner rules](https://github.com/warpdotdev/open-factory-spec/blob/main/SPEC.md)

## Decision

[ADR 0049](../adr/0049-runner-requirements.md) keeps each delivery on one machine. The [capability table](../specs/02-runtime.md#runner-and-hook-requirements) covers native macOS, the runtime default and repository-backed before-write policies. Other valid platform declarations remain available for inspection and block affected runs.

[ADR 0060](../adr/0060-cursor-hooks.md) later replaced these write policies with Cursor-format hooks.

## Desktop flow

See page 13 of [Pencil](../design.pen). R01–R02 show runner definitions in Settings and the selected worker’s effective permissions and hook order. R03 compares the active workflow with a linked Herdr machine. The container in the mockup illustrates an unsupported request. The native captures exercise the macOS adapter.

Use one machine per run. Before launch, check every worker reachable from the selected entry point, including conditional routes. Keep checks and rework on the same machine. R04 shows automatic placement and queueing when compatible machines are busy. R05 preserves an incompatible manual choice and offers an explicit switch to automatic placement. R06 shows which factory hook denied a write and what happened to the run.

R07 shows how to reach R01 from **Factory → Settings**. Open the **Defaults** dropdown and choose **Runners**. R08 shows the other entry point. Open **Machines** at the bottom of the sidebar, expand a linked machine and select **Compatibility** to open R03 for that checkout.

## Scope

Resolve runner references, platform settings, worker defaults and overrides. Evaluate repository access, network constraints, credentials and tool permissions before launch. Define supported hook events, source trust, deferred loading and approval behavior. Keep grants and secret values local.

## Acceptance checks

- [x] Validate runner platform combinations and reject missing references. Distinguish invalid files from valid runners unavailable here.
- [x] Test inherited hooks, explicit clearing and factory hooks appended in order. A worker cannot remove mandatory factory hooks.
- [x] Block unenforceable declarations even if a hook is non-strict. Test load failures, deferred checkout, denials, timeouts and unanswered approval requests.
- [x] Verify secrets stay out of files, diffs and evidence. A declaration cannot grant permission to execute a setup script.

## Verification

[Execution tests](../../test/integration/execution.test.ts) cover admission, source trust and patch decisions. [Placement tests](../../test/integration/runner-queue.test.ts) cover missing reports, incompatible workers and capacity. [Desktop tests](../../test/live/panel-activity.ts) render R01–R08 in an isolated home. The existing [isolation](../../test/integration/isolation.test.ts), [preflight](../../test/integration/preflight.test.ts) and [factory](../../test/integration/factory.test.ts) tests cover the underlying sandbox, permissions and validation.

Next phase · [45 Resolve shared components and imports](45-components.md)
