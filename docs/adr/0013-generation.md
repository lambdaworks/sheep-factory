# ADR 0013. Generate one bounded edit from discovery evidence

Accepted on 2026-12-16. Extends [ADR 0008](0008-experiments.md).

## Context

The benchmark can compare two revisions but an owner has to write the proposed change first. Free-form task text and held-out checks could leak into generated instructions.

## Decision

Select a fixed instruction from duplicate, boundary, ordering or general regression guidance using only discovery cases or an unsuppressed automatic production pattern. Append it to one existing builder body or scoped skill. Save the candidate digest, baseline, discovery references and target. Use the existing comparison protocol and owner approval transaction. Freeze scheduled candidates at setup.

## Consequences

This makes generation repeatable and keeps raw owner comments out of the prompt. A rule may miss the reason for a failure. The owner reviews the exact diff and evidence. Introducing a model that writes arbitrary instructions would require separate evaluation and privacy controls.

[Improvement specification](../specs/07-improvement.md) · [Operating guide](../operations.md)
