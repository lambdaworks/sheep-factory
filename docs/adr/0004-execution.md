# ADR 0004. Reconcile launches before retrying

Accepted on 2026-12-16 for iteration 04.

## Context

A timeout cannot tell us whether Core received a command. An idle terminal cannot prove that a patch is correct.

## Decision

Persist an intent and unique execution label before dispatch. Reattach by identity. Require a fresh structured result and independent checks. Leave ambiguous attempts for inspection. Use Codex first behind an adapter.

Each delivery stage commits its execution UUID, input digest, attempt, argv and working directory before launch. A separate trusted wrapper accepts one input digest and creates one result. The coordinator matches the Core address and labels, checks the exit reason and validates the structured envelope before advancing. A missing or conflicting terminal never triggers automatic redispatch.

## Alternatives considered

Automatic resend can launch two writers. Matching terminal prose to success is fragile across agents and versions.

## Consequences

Some jobs require manual recovery. Add another agent only after it passes the same recovery and result tests. Revisit retries if Core provides durable idempotency keys.

## Affected specifications

[Core execution and recovery](../specs/02-runtime.md) · [Data and command contracts](../specs/03-storage.md) · [Delivery and owner review](../specs/05-delivery.md)
