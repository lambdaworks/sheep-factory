# ADR 0005. Separate worktree edits and owner authority

Status is proposed. Recorded on 2026-12-15.

## Context

The builder edits project code. Project scripts and worker messages can contain instructions that should never authorize a decision.

## Decision

Use a private worktree per run on a trusted local project. Constrain worker writes and access to host services. Keep approvals, credentials, trusted check definitions and factory revisions under the coordinator's control. Fail closed on missing controls.

## Alternatives considered

A worktree alone shares Git metadata and host access. Running everything in a remote disposable VM would delay local use.

## Consequences

Restrict early use to reviewed code and enforce adapter permissions. No automatic publication. Revisit isolation before running external contributions or remote commands.

## Affected specifications

[Core execution and recovery](../specs/02-runtime.md) · [Data and command contracts](../specs/03-storage.md) · [Factory configuration and compatibility](../specs/04-factory.md) · [Delivery and owner review](../specs/05-delivery.md) · [Activation and rollback](../specs/08-revisions.md) · [Projects, schedules and remote execution](../specs/09-expansion.md)
