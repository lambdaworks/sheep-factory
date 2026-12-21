# 0031 Separate stage prompts from reusable workers

Accepted on 2026-12-18. Extends [ADR 0003](0003-open-factory.md) and [ADR 0024](0024-visual-editor.md).

## Context

The workflow editor needs to insert a step such as Verify and assign it to an existing or new worker. Delivery and benchmark selection previously identified Build by its position. An extra stage would cause that assumption to select the wrong worker or skip checks.

## Decision

Follow the unconditional edges from the foreman’s first stage to the independent reviewer. Require the path to visit every stage exactly once. The first review route identifies the builder that receives rework. The second goes to `end`. Enforce the existing worker roles for those three positions and the single unconditional disposition gate.

Treat additional stages as read-only analysis. They return a short report, which later workers receive with the other evidence. Only Build can return file edits. Run independent checks on its frozen patch before any downstream stage. Keep earlier planning reports on rework and replace reports derived from the old patch.

Pin the additional adapter only for workflows that need it. Existing three-stage factories retain their canonical manifest and revision digest. Older runtimes reject the new adapter.

Keep assignments in the stage YAML and shared worker instructions in one worker file. New workers inherit model settings unless explicitly overridden. Resolve the whole private draft before accepting a structural change. Preserve the existing activation review.

## Consequences

Each additional stage incurs another worker invocation. Reuse changes the reach of an edit, so the editor lists all stages using the worker. Additional writers, arbitrary branches and extra approval gates remain outside this execution profile.

[Iteration 28](../plans/28-workflow.md) · [Factory specification](../specs/04-factory.md#cfg-5-visual-editing)

[ADR 0046](0046-blueprint-routing.md) supersedes linear traversal for Phase 42 and specifies session continuity.
