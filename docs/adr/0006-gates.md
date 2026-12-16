# ADR 0006. Bind owner decisions to an exact candidate

Accepted on 2026-12-16 for iteration 04.

## Context

A changed patch can invalidate a review. A worker can finish while checks fail.

## Decision

Use a foreman for workflow judgment and deterministic checks for allowed transitions. Require a fresh independent reviewer and an explicit owner disposition on the reviewed snapshot. Cap rework at three builder attempts by default.

The foreman proposes routes for all three possible dispositions at scope time. Validate those routes against the pinned blueprint before building. The owner chooses one at a fresh gate. Store the owner decision before branch creation and reconcile interrupted publication with an atomic Git reference update. The versioned JSON bridge records a receipt for each decision request.

## Alternatives considered

Agent-selected approval or automatic merge would conflate technical quality and owner intent.

## Consequences

The owner remains on the delivery path. Rework invalidates evidence. Any change to merge authority needs a separate decision.

## Affected specifications

[Product and panel](../specs/01-product.md) · [Factory configuration and compatibility](../specs/04-factory.md) · [Delivery and owner review](../specs/05-delivery.md)
