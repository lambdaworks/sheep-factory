# ADR 0001. Run a local engine behind Herdr Desktop

Status is proposed. Recorded on 2026-12-15.

## Context

A user can close the panel while a long check runs. Both Mini Factory and Herdr Automations already separate their Desktop mods and local commands.

## Decision

Use a native mod, a TypeScript CLI and a detached coordinator per active run. Herdr Core hosts labeled jobs. The CLI reads persistent state and records owner commands. Reconcile unfinished work on startup and refresh.

## Alternatives considered

A panel-only loop loses progress when the view closes. A hosted service would need accounts, synchronization and remote custody of evidence.

## Consequences

The first release targets one Mac and one local owner. The CLI must work with the panel closed. Revisit the coordinator lifetime if unattended scheduling needs a persistent service.

## Affected specifications

[Product and panel](../specs/01-product.md) · [Core execution and recovery](../specs/02-runtime.md) · [Projects, schedules and remote execution](../specs/09-expansion.md)
