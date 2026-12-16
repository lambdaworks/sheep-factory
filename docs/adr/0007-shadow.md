# ADR 0007. Measure recommendations in shadow mode

Accepted on 2026-12-16 for iteration 06.

## Context

Showing a recommendation can bias the owner label. Counting retries can make one difficult task dominate the results.

## Decision

Record a hidden recommendation before the decision. Pair it with the same candidate and count first attempts by logical task. Distinguish correctness, workflow outcome and later regressions.

Use a deterministic local evaluator for the first shadow version. A score is visible only after the matching disposition. Compare delivery versions inside the writer transaction to settle races. Measure the first presented gate once per logical task. An explicit replacement links to a failed run only before that run has presented a candidate.

Run the imported task scorer separately after acceptance or discard. Local classification uses fixed evidence checks. A model-backed classifier requires separate opt-in, one durable claim and a bounded background request. Keep scoring failures outside delivery authority.

## Alternatives considered

A single aggregate agreement score hides missed defects and unnecessary holds. Using acceptance alone also counts scope changes as defects.

## Consequences

Late scores and unknown outcomes reduce coverage. Report those gaps. Revisit visible recommendations only after measuring bias and error rates.

## Affected specifications

[Product and panel](../specs/01-product.md) · [Shadow scoring and quality metrics](../specs/06-quality.md) · [Proposals and replay](../specs/07-improvement.md)
