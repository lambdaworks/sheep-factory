# Iteration 01. Recover one Core job

[Documentation](../README.md) · Start here

Recover the same harmless job after a lost launch response.

## Scope

[Core execution and recovery](../specs/02-runtime.md)

Requirements cover RUN-1, RUN-2, RUN-3.

[ADR 0001](../adr/0001-desktop.md) · [ADR 0004](../adr/0004-execution.md) · [ADR 0005](../adr/0005-trust.md)

## Implementation order

1. Create a minimal TypeScript CLI, test runner and temporary fixture directory. Keep the adapter behind an interface.
2. Record the installed Core version and actual command capabilities. Check dispatch, exact label lookup, wait, terminal opening and cancellation.
3. Build a fixture that writes a unique result after a delay. Save its launch intent locally before dispatch.
4. Simulate a lost response after Core accepts the job. Restart the CLI and attach by execution ID.
5. Add an adapter fake for zero matches, conflicting matches, blocked input, timeout and malformed output.

## Acceptance checks

- [ ] Run the fixture twice with the same request ID. Count one terminal and one result.
- [ ] Kill the observer while the fixture runs. Reattach after it exits and verify the exact result hash.
- [ ] Confirm ambiguous matches cause inspection with zero further launches.

## Exit criteria

A capability report, tested adapter and reproducible recovery demo. If Core cannot reconcile a job, leave that path in inspection and document the missing capability before enabling real workers.

Continue with [02 Persist runs and decisions](../plans/02-store.md).
