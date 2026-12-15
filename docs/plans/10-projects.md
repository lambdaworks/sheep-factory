# Iteration 10. Separate project histories

[Documentation](../README.md) · Requires [09 Approve and undo a local revision](../plans/09-activate.md)

Operate two trusted repositories without mixing work or evidence.

## Scope

[Product and panel](../specs/01-product.md) · [Data and command contracts](../specs/03-storage.md) · [Projects, schedules and remote execution](../specs/09-expansion.md)

Requirements cover UI-1, DATA-1, EXT-1.

[ADR 0001](../adr/0001-desktop.md) · [ADR 0002](../adr/0002-storage.md) · [ADR 0004](../adr/0004-execution.md) · [ADR 0005](../adr/0005-trust.md) · [ADR 0006](../adr/0006-gates.md) · [ADR 0007](../adr/0007-shadow.md) · [ADR 0010](../adr/0010-expansion.md)

## Implementation order

1. Add the machine-scoped project picker and explicit rebinding flow.
2. Enforce project scope on every query, artifact lookup, worker launch and decision.
3. Add a machine concurrency limit and per-project writer locks.
4. Implement an opt-in aggregate count view with project-specific drill-down.

## Acceptance checks

- [ ] Bind two repositories with the same display name and a symlink alias. Verify correct identity handling.
- [ ] Switch projects while a gate is open. Reject an attempt to apply the old decision to the new project.
- [ ] Run both projects concurrently and confirm separate revisions, budgets and evidence.

## Exit criteria

Two independent project histories. Disable aggregate views without altering either binding.

Independent follow-ups include [11 Schedule bounded local work](../plans/11-schedule.md) and [12 Reconnect to a remote run](../plans/12-remote.md).
