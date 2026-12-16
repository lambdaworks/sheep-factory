# Iteration 11. Schedule bounded local work

[Documentation](../README.md) · Requires [10 Separate project histories](../plans/10-projects.md)

Create a paused recurring request and run it once per scheduled occurrence.

## Scope

[Data and command contracts](../specs/03-storage.md) · [Projects, schedules and remote execution](../specs/09-expansion.md)

Requirements cover DATA-2, EXT-1, EXT-2.

[ADR 0001](../adr/0001-desktop.md) · [ADR 0002](../adr/0002-storage.md) · [ADR 0004](../adr/0004-execution.md) · [ADR 0005](../adr/0005-trust.md) · [ADR 0010](../adr/0010-expansion.md)

## Implementation order

1. Define a schedule record and adapt the local scheduling mechanism to submit factory requests.
2. Add preview, pause, enable, disable and occurrence history.
3. Deduplicate by schedule and UTC instant. Enforce busy-project and missed-occurrence behavior.
4. Surface skips, coalescing, launch failures and the resulting run link.

## Acceptance checks

- [x] Use a fake clock for daylight-saving gaps and repeated hours. Compare previews to actual occurrences.
- [x] Restart the scheduler during dispatch. Verify a single request receipt.
- [x] Disable a schedule while a job is running. Confirm pending requests stop and the existing job remains visible.

## Verification on 2026-12-16

The fake clock covered both DST transitions, missed times, restart, coalescing and disablement during delivery. The test parsed the generated launch agent with plutil and rejected another project ID. No login agent was installed.

See [tests](../../test/integration/machine.test.ts), [ADR 0012](../adr/0012-machine.md) and [operations](../operations.md). Run `npm test` and `npm run typecheck`.

## Exit criteria

A local schedule demo with an explicit off switch. Leave schedules paused on installation.

Return to the [iteration index](../README.md).
