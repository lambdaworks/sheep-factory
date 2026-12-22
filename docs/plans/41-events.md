# 41 Route provider events and authenticated webhooks

**Local custom events and GitHub verification implemented · Live delivery check open** · [Alignment review](../open-factory-alignment.md) · Follows [40 Dispatch UTC cron and migrate daily schedules](40-cron.md)

Match incoming events to authorized automations and prevent duplicate delivery.

[Machine authority](../adr/0012-machine.md) · [Trust](../adr/0005-trust.md) · [Upstream sections 5.4 and 5.6](https://github.com/warpdotdev/open-factory-spec/blob/main/SPEC.md)

## Decision

GitHub ships first. The owner sets up the relay that brings requests to the Mac, for example with an agent in Herdr. Sheep Factory publishes the [relay contract, setup prompt and local delivery script](../webhook-relay.md) and hosts nothing. See [ADR 0052](../adr/0052-github-webhooks.md).

## Scope

Parse webhook sources and link them to automation triggers. Document supported providers, event names and filters. Reuse admission checks and occurrence history from cron. Treat external payloads as untrusted task data. Limit retained payloads and keep secret values in machine storage.

## Custom events · implemented

See [ADR 0045](../adr/0045-local-events.md), [commands](../operations.md#local-custom-events) and [Pencil](../design.pen) F58–F60 and W22–W23. Start with an owner-issued local CLI event for a selected checkout. Accept a named event, JSON payload and stable delivery ID. Match the Phase 39 definition using provider `custom`, its exact event name and all declared filter values. Include a copyable command in the trigger editor and a Test trigger action that previews matching definitions without starting work. Require separate machine authorization for real delivery, enforce project scope, redact payloads and deduplicate retries. Add authenticated webhook delivery after the receiver design is approved. Evaluate native Herdr event sources separately.

## GitHub verification · implemented

See [ADR 0052](../adr/0052-github-webhooks.md) and [commands](../operations.md#github-webhooks). The CLI verifies a supplied request, stores its secret on this Mac and routes pull request, issue and push events to authorized automations.

## Acceptance checks

- [x] Exercise a custom event from a local script, a nonmatching payload, a dry run, a duplicate and an unauthorized checkout.

- [x] Match provider and event. Require every declared filter to match. Missing filter constraints act as wildcards. Diagnose unknown predicates without widening the match.
- [x] Validate authentication mode, secret reference, signature scheme and delivery ID header. Reject unsupported modes and failed authentication before dispatch.
- [x] Replay a delivery across a restart. Verify deduplication per matching automation, project isolation and redacted diagnostics.
- [x] Pause an automation or change its pinned revision during intake. Confirm stale events cannot bypass owner authorization.
- [x] Keep a request when no decision was made, set a refused one aside and remove a delivered one.
- [ ] Receive a live GitHub delivery through an owner-built relay, including one sent while the Mac was asleep.

## Verification

The [matching tests](../../src/machine/event-match.test.ts), [machine tests](../../test/integration/machine.test.ts), [workflow editor](../../test/integration/workflow.test.ts) and [Runs controls](../../test/integration/event-panel.test.ts) exercise the local flow with synthetic payloads and an offline Codex fixture. The [native capture](../../test/support/capture-events.js) renders E01–E05 in an isolated Desktop home without dispatch. Run `node --test --test-name-pattern="Events renders" test/live/panel-activity.ts` for those screens. No external event provider or paid model was exercised.

The [webhook tests](../../test/integration/webhooks.test.ts) use GitHub's published signature example, synthetic payloads and a synthetic secret. They cover replays, altered headers, a pause during intake and backups. No live GitHub delivery was exercised. On 2026-12-22 the static checks, all 333 offline tests, 6 live Core tests and the private Desktop and panel size checks passed with Node 26.9.0.

Next proposed phase · [42 Execute blueprint branches and preserve sessions](42-blueprints.md)
