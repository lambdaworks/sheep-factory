# ADR 0004. Reconcile launches before retrying

Status is proposed. Recorded on 2026-12-15.

## Context

A timeout cannot tell us whether Core received a command. An idle terminal cannot prove that a patch is correct.

## Decision

Persist an intent and unique execution label before dispatch. Reattach by identity. Require a fresh structured result and independent checks. Leave ambiguous attempts for inspection. Use Codex first behind an adapter.

## Alternatives considered

Automatic resend can launch two writers. Matching terminal prose to success is fragile across agents and versions.

## Consequences

Some jobs require manual recovery. Add another agent only after it passes the same recovery and result tests. Revisit retries if Core provides durable idempotency keys.

## Affected specifications

[Core execution and recovery](../specs/02-runtime.md) · [Data and command contracts](../specs/03-storage.md) · [Delivery and owner review](../specs/05-delivery.md)
