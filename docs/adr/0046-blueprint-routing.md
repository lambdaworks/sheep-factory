# 0046 Commit the selected route and verify session identity

Accepted on 2026-12-21 for [Phase 42](../plans/42-blueprints.md). Supersedes the linear traversal rule in [ADR 0031](0031-workflow-stages.md). The worker and file authority boundaries still apply.

## Context

Two routes can both apply. A worker can be interrupted between reporting an observation and launching a child. Replaying the prompt after a restart could change the choice or repeat a paid call. A worker name alone cannot establish continuity.

## Decision

Resolve sibling destinations in each scope. Identify the independent reviewer by its single disposition gate and the writer by that gate’s rework destination. Reject any reachable route that could bypass Build, independent checks or owner review. Keep otherwise valid disconnected stages for inspection.

The enclosing worker assesses all conditions against the current evidence. It returns ordered booleans and a short reason. The coordinator selects the first match and commits the result, next cursor, scope stack and session references together before dispatch. Pause for inspection on a missing match, a fourth traversal of the same transition in an attempt or more than 128 transitions in one attempt. A paused route cannot be retried by resuming its completed call.

Use the adapter’s thread identity for inline work. Require a new identity for each child invocation. A nested scope runs its internal stages and returns a validated summary to its caller. Its internal reports stay within that scope. A child cannot call an ancestor. Rework starts a fresh builder, preserves planning evidence and replaces candidate-specific evidence.

## Consequences

Conditional decisions and nested summaries can add model calls. The original three-stage factory retains its revision and adapter contract. Extended plans pin ordered-sessions-v1. Reimport existing extended factories to adopt the new contract. Existing snapshots remain readable. The Codex CLI must support JSON events and resuming a specific thread. Missing or changed thread identity stops delivery before another stage can run.
