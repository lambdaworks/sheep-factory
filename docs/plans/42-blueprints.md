# 42 Execute blueprint branches and preserve sessions

**Proposed · Awaiting review** · [Alignment review](../open-factory-alignment.md) · Follows [41 Route provider events and authenticated webhooks](41-events.md)

Follow ordered transitions and keep inline stages in the enclosing worker session.

[Delivery](../specs/05-delivery.md) · [Workflow stages](../adr/0031-workflow-stages.md) · [Upstream section 5.3](https://github.com/warpdotdev/open-factory-spec/blob/main/SPEC.md)

## Decision for review

Which routing decisions may a worker propose, and which must the coordinator enforce? Keep file authority, independent checks and owner acceptance under coordinator control.

## Scope

Replace positional assumptions about Build and Review with an explicit execution path. Model ordered branches, nested scopes, child results and bounded rework. Record the selected edge and supporting context. Preserve the current delivery workflow as a regression fixture.

Make session continuity observable. Reuse the enclosing session for inline stages and pass declared inputs and outputs across child boundaries. Report unavailable session support before promising continuity.

## Acceptance checks

- [ ] Run a branch where two conditions match and verify the first applicable edge wins. Reject unknown destinations, cyclic worker containment and unreachable scope completion.
- [ ] Exercise two consecutive inline stages and a child worker. Verify actual session identity, context continuity and isolation of child state.
- [ ] Resume after a recorded transition without repeating a worker call. Bound repeated routes and preserve evidence across rework.
- [ ] Keep a disconnected but valid stage addressable for phase 43. Verify no route can accept a patch without the required independent checks and owner decision.

## Verification

Extend [delivery](../../test/integration/delivery.test.ts), [Codex](../../test/integration/codex.test.ts) and [workflow](../../test/integration/workflow.test.ts) tests. Use a traced fake adapter, then document a real session demonstration for each supported adapter.

Next proposed phase · [43 Support multiple gates and targeted entry](43-gates.md)
