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

- [x] Race two observers after a lease expires. Assert one valid generation and no duplicate dispatch.
- [x] Crash after artifact rename and before transaction commit. Confirm safe orphan cleanup.
- [x] Replay a receipt with matching and conflicting payloads. Restore a backup and compare event order and projections.

## Exit criteria

The [store](../../src/storage/store.ts) persists a timeline across process restarts. The [database module](../../src/storage/database.ts) applies versioned SQL in a transaction. A failed migration rolls back. Future upgrades of an existing schema first save a database and object snapshot. Restore a verified backup to a new directory if the original database is unusable.

## Implementation notes

- The [JSON bridge](../../src/commands.ts) commits the queued event, projection and create receipt together before waking the [coordinator](../../src/runtime/coordinator.ts). The original positional commands remain available for direct observation.
- A lease lasts 30 seconds. A checkpoint renews it after verifying the owner token, generation and expiry. A dead local process releases ownership early. Replacing a coordinator never resets a dispatch claim.
- A run event contains the structured fixture snapshot needed to rebuild the projection. Receipts bind each mutation ID to its normalized payload hash. The database retains the request reservation across Core calls. An interrupted command can reconcile its original execution.
- The [artifact store](../../src/storage/artifacts.ts) keeps verified input and result bytes by SHA-256. It uses private files and excludes raw terminal output. The fixture records structured fields and redacts known credential patterns from reasons.
- Each fixture represents one task, one run and one execution. Factory revisions, checks and owner dispositions enter the schema in later iterations.

## Verification

- `npm run typecheck` passed.
- `npm test -- test/live/core.ts` passed 14 offline tests and one live integration test on Node 26.8.1 and Core 0.1.23.
- The [store tests](../../test/integration/store.test.ts) elected one of six dispatchers, then one of two replacement observers. They rejected stale writes, killed a transaction after object rename, compared replayed projections and rejected corrupt backups.
- The [live test](../../test/live/core.ts) recovered a completed job after observer termination, read it again after removing its terminal and confirmed cancellation. The detached JSON run completed after its caller exited. A repeated create returned the original receipt and retained one terminal.

Continue with [03 Validate and snapshot a factory](../plans/03-import.md).
