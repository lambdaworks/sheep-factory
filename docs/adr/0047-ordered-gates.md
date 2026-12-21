# 0047 Keep stage answers separate from patch authority

Accepted for [Phase 43](../plans/43-gates.md). Extends [routing and sessions](0046-blueprint-routing.md) and [event authorization](0045-local-events.md).

## Context

A stage can ask several questions. Each answer may change which question or route applies next. A direct launch can lack the scope, prior evidence or session normally supplied by the workflow.

## Decision

Keep gate names in declaration order in the manifest. The canonical object encoding sorts keys, so a separate array carries order. Pin the ordered-gates-v1 adapter for workflows with additional questions.

Persist one question at a time. A receipt binds the answer to its project, run, version, revision, stage visit, enclosing scope, attempt, gate ID, evidence and prior responses. Commit the response and next state together. A false condition records a skip. Exact answer comparisons use the current stage visit. Natural-language conditions use the enclosing worker’s assessment. The coordinator chooses the first matching edge. Only the independent reviewer’s final, unconditional disposition gate can authorize delivery.

Keep the default Foreman path. An explicit local custom worker can report on the task and eligible path names. A root stage outside that path may run alone if it ends immediately, needs no enclosing session and can use the accepted patch and check results supplied by the owner. Reject writers, reviewers and unfulfilled prerequisites. The report adapter accepts only a summary. It has no file-edit or publication transition.

Use the same checks for local events and repository schedules. Bind a stage grant to one immutable accepted run in the same checkout. Recheck the source at authorization and dispatch. A trigger payload cannot select evidence or supply task instructions.

## Consequences

An unanswered question holds the delivery slot until the owner answers or cancels. A read-only report releases it without acquiring a branch. Another source run requires fresh authorization. Remote placement retains its existing full-workflow contract.
