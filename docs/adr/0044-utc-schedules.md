# 0044 Authorize UTC schedules per checkout

Accepted for [Phase 40](../plans/40-cron.md). Extends [ADR 0043](0043-automation-definitions.md).

## Context

A repository can describe recurring work. Each machine owner controls whether that work may consume local resources and model credits. Existing daily tasks may include private acceptance criteria or follow local daylight saving changes.

## Decision

Derive the schedule list from the active immutable revision. Keep grants and occurrence history in the private scheduler database. Authorizing a trigger verifies the reviewed project, revision, generation and exact task. Reuse the existing schedule tables, transaction, deterministic run receipt, capacity checks and post-commit wake. The project, automation folder, trigger name and UTC minute identify each occurrence. Limit catch-up to 2,048 occurrences per tick and retain the remaining cursor for subsequent ticks.

Only Foreman deliveries without run overrides or schedule filters are eligible. Require a nonempty prompt. Apply ordinary Codex validation at launch. An activation pauses existing grants and clears pending work in the same transaction. A new grant begins after the authorization minute.

Conversion writes a private draft on explicit request. Preserve the Markdown task and carry acceptance criteria, task type, seconds and optional bug ID in the Open Factory extension field `x-sheep-task`. Use ordinary file review, save and activation. Never infer permission from a converted file. Keep wall-time schedules and other adapters local.

## Consequences

One timer services both schedule types. A trigger rename gets a new identity. Reauthorizing an unchanged name retains its history. Review is required after restore even when the file contents match a previously approved revision. Local history and personal grants stay out of Git.
