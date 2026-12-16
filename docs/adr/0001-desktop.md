# ADR 0001. Run a local engine behind Herdr Desktop

Accepted on 2026-12-16 in [iteration 05](../plans/05-panel.md).

## Context

A user can close the panel while a long check runs. Both Mini Factory and Herdr Automations already separate their Desktop mods and local commands.

## Decision

Use a native mod, a TypeScript CLI and a detached coordinator per active run. Herdr Core hosts labeled jobs. The CLI reads persistent state and records owner commands. Reconcile unfinished work on startup and refresh.

Register a GPUI overlay through the command palette. Each instance confirms its current local checkout. Keep only the draft, navigation and last visible snapshot in the view. Reject remote spaces. Snapshot replies from a previous selection cannot replace the current view.

Desktop's program runner accepts argument arrays without a stdin channel. Transfer mutation JSON through a newly allocated private directory. Pass the directory token as an argument and remove the request on read. The CLI also accepts the same envelope on stdin. Keep task and decision text out of process arguments.

The store registers panel-managed deliveries. A detached Node process claims observation under the SQLite writer lock. Run versions fence late writes, and persisted execution IDs prevent a second launch. Refresh can wake an orphaned run. An ambiguous Core identity still pauses for inspection.

## Alternatives considered

A panel-only loop loses progress when the view closes. Installing a toolbar button would require changes to personal layouts. A hosted service would need accounts, synchronization and remote custody of evidence.

## Consequences

The first release targets one Mac and one local owner. The CLI must work with the panel closed. Revisit the coordinator lifetime if unattended scheduling needs a persistent service.

## Affected specifications

[Product and panel](../specs/01-product.md) · [Core execution and recovery](../specs/02-runtime.md) · [Projects, schedules and remote execution](../specs/09-expansion.md)
