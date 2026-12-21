# 43 Support multiple gates and targeted entry

**Proposed · Awaiting review** · [Alignment review](../open-factory-alignment.md) · Follows [42 Execute blueprint branches and preserve sessions](42-blueprints.md)

Pause for named decisions and start work at an eligible worker or stage.

[Gate authority](../adr/0006-gates.md) · [Delivery](../specs/05-delivery.md) · [Automation definitions](39-automations.md)

## Decision for review

Which worker and stage entry points are safe for automated work? Make missing prerequisites and unavailable execution capabilities visible before launch.

## Scope

Evaluate gates in declaration order, including conditional gates. Store answers separately from worker output. Bind each answer to the pending gate, scope, attempt, revision and relevant evidence. Show the prompt and requested output in Work.

Resolve direct targets using the activated blueprint. Validate prerequisites even when the target is outside the normal start path. Retain the existing owner decision for patch delivery.

## Acceptance checks

- [ ] Exercise two gates, a skipped conditional gate and an edge that uses the first answer. A pending gate survives restart.
- [ ] Reject an answer from the wrong project, attempt or gate. Retrying a valid receipt cannot advance twice.
- [ ] Target a disconnected stage, an explicit worker and the default foreman. Reject absent required context and forbidden stage overrides.
- [ ] Verify a direct start cannot skip required review, manufacture approval or expand file permissions.

## Verification

Add restart and stale-answer cases to [delivery](../../test/integration/delivery.test.ts), target resolution to [factory](../../test/integration/factory.test.ts) and native decision journeys to [Work](../../test/integration/work.test.ts).

Next proposed phase · [44 Enforce runner and hook requirements](44-runners.md)
