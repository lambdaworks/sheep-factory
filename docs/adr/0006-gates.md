# ADR 0006. Bind owner decisions to an exact candidate

Status is proposed. Recorded on 2026-12-15.

## Context

A changed patch can invalidate a review. A worker can finish while checks fail.

## Decision

Use a foreman for workflow judgment and deterministic checks for allowed transitions. Require a fresh independent reviewer and an explicit owner disposition on the reviewed snapshot. Cap rework at three builder attempts by default.

## Alternatives considered

Agent-selected approval or automatic merge would conflate technical quality and owner intent.

## Consequences

The owner remains on the delivery path. Rework invalidates evidence. Any change to merge authority needs a separate decision.

## Affected specifications

[Product and panel](../specs/01-product.md) · [Factory configuration and compatibility](../specs/04-factory.md) · [Delivery and owner review](../specs/05-delivery.md)
