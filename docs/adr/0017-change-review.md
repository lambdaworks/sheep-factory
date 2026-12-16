# ADR 0017. Share one comparison across Work and Improve

Accepted on 2026-12-16. Extends [ADR 0014](0014-work.md) and [ADR 0009](0009-activation.md).

## Context

Threshold proposals and builder benchmarks had separate review controls. A reviewer switching from a proposal to Quality had to reconstruct the relevant filters. A successful offline comparison could be mistaken for a production result.

## Decision

Use the same detail view for a proposal opened from Work, Suggestions or Experiments. The panel matches the proposal or experiment and the exact comparison against the current Work queue before offering approval. Use the existing approval request and server verification. Pin the selected replay while inspecting history.

Show the proposed edit and paired evidence together. Keep owner actions outside the scroll area. Require an explicit rejection with a reason. Invalidate that form when the selection or approval changes.

Link Quality to production deliveries on the base revision before approval and the approved revision afterward. Reuse the existing generation-specific observation policy for follow-up. Keep offline outcomes, discovery counts and production samples separate.

## Consequences

Back returns to the selected comparison. A new replay or a finished benchmark can require reopening the current result. A general Quality report can include more deliveries than a follow-up window, including deliveries from a different generation of the same revision. Only the follow-up window determines alerts. The panel introduces no new decision command or database migration.

[Product and panel](../specs/01-product.md#ui-4-improve) · [Iteration 16](../plans/16-improve.md)
