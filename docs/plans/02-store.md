# Iteration 02. Persist runs and decisions

[Documentation](../README.md) · Requires [01 Recover one Core job](../plans/01-core.md)

Restart a coordinator without losing events or duplicating work.

## Scope

[Core execution and recovery](../specs/02-runtime.md) · [Data and command contracts](../specs/03-storage.md)

Requirements cover RUN-1, RUN-2, DATA-1, DATA-2, DATA-3.

[ADR 0001](../adr/0001-desktop.md) · [ADR 0002](../adr/0002-storage.md) · [ADR 0004](../adr/0004-execution.md) · [ADR 0005](../adr/0005-trust.md)

## Implementation order

1. Create versioned SQLite migrations for project, task, run, execution, lease, event, receipt and artifact records. Use a temporary database for tests.
2. Replace the fixture intent store with transactional dispatch claims. Fence stale coordinators by generation.
3. Implement the versioned CLI envelope and read commands. Add cancellation and reconciliation.
4. Write content-addressed artifacts and verify references. Add redaction and cleanup previews.
5. Implement backup, restore and read-model rebuild. Add later domain tables in the iterations that use them.

## Acceptance checks

- [ ] Race two observers after a lease expires. Assert one valid generation and no duplicate dispatch.
- [ ] Crash after artifact rename and before transaction commit. Confirm safe orphan cleanup.
- [ ] Replay a receipt with matching and conflicting payloads. Restore a backup and compare event order and projections.

## Exit criteria

A durable fixture timeline that survives process restarts. Restore the pre-migration backup if database verification fails.

Continue with [03 Validate and snapshot a factory](../plans/03-import.md).
