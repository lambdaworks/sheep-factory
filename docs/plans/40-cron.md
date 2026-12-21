# 40 Dispatch UTC cron and migrate daily schedules

**Proposed · Awaiting review** · [Alignment review](../open-factory-alignment.md) · Follows [39 Author and validate automation files](39-automations.md)

Run each authorized occurrence once and retain local schedules that cannot convert safely.

[Schedules](../specs/09-expansion.md) · [Machine authority](../adr/0012-machine.md) · [Schedule reads](../adr/0035-schedule-reads.md)

## Decision for review

How should existing local-time schedules migrate? Offer an explicit conversion preview. Keep the original schedule available when its timing or task semantics cannot be represented exactly.

## Scope

Reuse the [scheduler](../../src/machine/schedules.ts) for admission, missed occurrences, coalescing and recovery. Add UTC cron previews, named trigger identity and the automation body as the task prompt. Document supported expressions and reject unsupported ones before dispatch. Start with foreman delivery.

Separate repository enablement from local authorization. Surface both states in Work. Preserve private occurrence history and avoid copying personal task text into Git without review.

## Acceptance checks

- [ ] Compare previews with dispatch for weekdays, month boundaries, named schedules and unsupported expressions. Verify UTC times stay stable across local clock changes.
- [ ] A disabled definition, unapproved clone, revoked grant or stale generation cannot dispatch. Pausing pending work leaves an existing run visible.
- [ ] Race two ticks and restart after a claim. Verify one receipt per project, automation, trigger and scheduled instant. Check busy and missed slots.
- [ ] Migrate a UTC daily task without dual dispatch. Keep a daylight-saving wall-time task and local benchmark schedule intact when conversion would change behavior. Retry migration safely.

## Verification

Extend fake-clock, restart and generation tests in [machine](../../test/integration/machine.test.ts) and verify [panel](../../test/integration/panel.test.ts) previews against history. Use isolated launch fixtures. Leave personal agents and schedules untouched.

Next proposed phase · [41 Route provider events and authenticated webhooks](41-events.md)
