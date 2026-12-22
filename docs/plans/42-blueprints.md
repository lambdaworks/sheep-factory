# 42 Execute blueprint branches and preserve sessions

**Implemented · Live Codex demonstration pending** · [Alignment review](../open-factory-alignment.md) · Follows [41 Route provider events and authenticated webhooks](41-events.md)

Follow ordered transitions and keep inline stages in the enclosing worker session.

[Delivery](../specs/05-delivery.md) · [Workflow stages](../adr/0031-workflow-stages.md) · [Upstream section 5.3](https://github.com/warpdotdev/open-factory-spec/blob/main/SPEC.md)

## Routing authority

The worker reports which conditions match and why. The coordinator selects the first matching destination and checks it against the pinned scope. Independent checks and owner acceptance remain mandatory. [ADR 0046](../adr/0046-blueprint-routing.md) records the session and recovery rules.

## Scope

Replace positional assumptions about Build and Review with an explicit execution path. Model ordered branches, nested scopes, child results and bounded rework. Record the selected edge and supporting context. Preserve the current delivery workflow as a regression fixture.

Make session continuity observable. Reuse the enclosing session for inline stages and pass declared inputs and outputs across child boundaries. Report unavailable session support before promising continuity.

## Acceptance checks

- [x] Run a branch where two conditions match and verify the first applicable edge wins. Reject unknown destinations, cyclic worker containment and unreachable scope completion.
- [x] Exercise two consecutive inline stages and a child worker. Verify actual session identity, context continuity and isolation of child state.
- [x] Resume after a recorded transition without repeating a worker call. Bound repeated routes and preserve evidence across rework.
- [x] Keep a disconnected but valid stage addressable for phase 43. Verify no route can accept a patch without the required independent checks and owner decision.

## Verification

[Blueprint integration tests](../../test/integration/blueprints.test.ts) step through a saved branch, compare adapter IDs and prior turns, inspect the child handoff and exercise rework, limits and recovery. [Workflow](../../test/integration/workflow.test.ts) covers route editing. The [Desktop fixture](../../test/support/capture-blueprints.js) captures twelve native views. The original [delivery](../../test/integration/delivery.test.ts) remains a regression fixture.

- Run the **demo** with `npm run test:live` against local Core. The [delivery exercise](../../test/live/delivery-live.ts) runs the original reminders checkout and an extended checkout. Scope and Plan share one persisted session. Trace and Isolate share a separate session. The first matching route leads to Diagnose.
- For **Codex**, the [offline adapter exercise](../../test/integration/codex.test.ts) uses a sandboxed stand-in, checks the resumed thread and rejects a different identity. Run `node src/cli.ts delivery probe` to check local support. With a working Factory login or Core credential and permission for paid requests, `SHEEP_FACTORY_LIVE_BLUEPRINT=1 node --test test/live/codex-live.ts` exercises the same session comparisons with the provider in a disposable checkout. It discards the candidate and checks scoring. The local probe reported session support and no configured credentials, so this provider demonstration was not run then. A later [real Codex run](47-conformance.md#real-codex-runs-on-2026-12-22) followed one branch chosen at a gate.

### Local results on 2026-12-21

With Node 26.8.1, `npm run verify` passed all 266 offline tests and `npm run test:live` passed all six Core tests. The isolated Desktop delivery and overlay checks passed. The initial Desktop run timed out on two autocomplete checks in an occluded window. After requesting a native frame once the editor was ready, `node --test test/live/panel-activity.ts` passed all ten activity checks, including both autocomplete cases and twelve distinct blueprint captures.

Next proposed phase · [43 Support multiple gates and targeted entry](43-gates.md)
