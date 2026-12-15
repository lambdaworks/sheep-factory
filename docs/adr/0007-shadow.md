# ADR 0007. Measure recommendations in shadow mode

Status is proposed. Recorded on 2026-12-15.

## Context

Showing a recommendation can bias the owner label. Counting retries can make one difficult task dominate the results.

## Decision

Record a hidden recommendation before the decision. Pair it with the same candidate and count first attempts by logical task. Distinguish correctness, workflow outcome and later regressions.

## Alternatives considered

A single aggregate agreement score hides missed defects and unnecessary holds. Using acceptance alone also counts scope changes as defects.

## Consequences

Late scores and unknown outcomes reduce coverage. Report those gaps. Revisit visible recommendations only after measuring bias and error rates.

## Affected specifications

[Product and panel](../specs/01-product.md) · [Shadow scoring and quality metrics](../specs/06-quality.md) · [Proposals and replay](../specs/07-improvement.md)
