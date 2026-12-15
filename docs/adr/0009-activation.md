# ADR 0009. Activate immutable local revisions with owner consent

Status is proposed. Recorded on 2026-12-15.

## Context

A proposal can become stale while another change ships. Existing runs need stable inputs.

## Decision

Make approval and the active revision switch one local transaction. Compare the base and evidence digests. Keep history and support an explicit undo. Restrict proposals to allowed targets.

## Alternatives considered

Editing files in place mixes old and new behavior. Opening an external pull request for every experiment expands the initial scope.

## Consequences

The local active revision can diverge from the imported tree. Display both digests. Revisit export and team review when shared factories become a requirement.

## Affected specifications

[Proposals and replay](../specs/07-improvement.md) · [Activation and rollback](../specs/08-revisions.md)
