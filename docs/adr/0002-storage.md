# ADR 0002. Keep events and current state in SQLite

Accepted in [iteration 02](../plans/02-store.md) on 2026-12-15.

## Context

A process can exit between a launch request and its reply. Operators need an audit trail and a fast queue.

## Decision

Commit append-only events, the current projection and idempotency receipts in one SQLite transaction. Keep large immutable objects in a private content-addressed directory. Use one store per machine with project-scoped keys.

## Alternatives considered

A directory of mutable JSON files makes competing decisions hard to serialize. A database server adds service setup to a local install.

## Consequences

No network file systems or cross-machine writers. Recovery must handle orphaned artifacts. Revisit if several machines need to edit the same run.

## Affected specifications

[Data and command contracts](../specs/03-storage.md) · [Activation and rollback](../specs/08-revisions.md)
