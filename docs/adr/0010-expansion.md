# ADR 0010. Keep intake and execution scoped to one machine

Recorded on 2026-12-15. Accepted on 2026-12-16 for machine-scoped intake. [ADR 0012](0012-machine.md) covers the implementation and remote execution boundary.

## Context

Project histories and permissions differ. A network retry can start a second job on another host.

## Decision

Add distinct project bindings first. Treat schedules as producers of deduplicated requests. Keep a remote run, its approvals and its artifacts on its enrolled execution machine. Route through a versioned bridge.

## Alternatives considered

A global queue with automatic failover could repeat work or transfer private evidence between projects.

## Consequences

Remote operation needs capability checks and explicit enrollment. Defer cross-project policy activation and automatic failover until a separate trust design exists.

## Affected specifications

[Projects, schedules and remote execution](../specs/09-expansion.md)
