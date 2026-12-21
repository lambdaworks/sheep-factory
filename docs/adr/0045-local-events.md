# 0045 Authorize custom events per checkout

Accepted on 2026-12-21 for the local part of [Phase 41](../plans/41-events.md). Extends [ADR 0043](0043-automation-definitions.md) and [ADR 0044](0044-utc-schedules.md).

## Context

A script can retry after losing a response. An event can match several automations and several triggers within one automation. Each checkout has one delivery slot. Event data can contain credentials or instructions from another system.

## Decision

Accept owner-issued events in the current local checkout. Use the JSON object solely for matching. Only the pinned automation prompt and reviewed task settings reach the Foreman. Desktop evaluates its editable sample in memory. The copied CLI command previews the active revision.

Grant permission for an exact trigger, checkout, revision, generation and task. Recheck permission after reading stdin and before submission. A pause revokes the grant and rejects pending work. Activation, rebinding and backup restore invalidate grants and pending work.

Reserve each delivery ID once per project. Freeze the routing decision, including rejections and empty matches. Record one original receipt per matching automation, preferring the first authorized matching trigger. Keep duplicate attempts for inspection. Use a separate event ledger because delivery IDs have no scheduled instant. Reuse regular delivery admission, receipts, transaction boundaries and coordinator recovery. Wake only after commit.

## Consequences

A retry cannot acquire new permission or consume another slot. A new occurrence needs a fresh delivery ID. The optional checkout timer also drains pending events. The owner can run a manual tick without installing a timer. Webhook authentication and transport still need a decision.
