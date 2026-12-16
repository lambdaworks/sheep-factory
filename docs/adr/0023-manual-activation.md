# ADR 0023. Review and activate owner changes independently

Accepted on 2026-12-16. Extends [ADR 0009](0009-activation.md) and [ADR 0022](0022-factory-editor.md).

## Context

Initial binding handles a new checkout. Later, owners need to change their instructions, models and workflow settings or return to an earlier configuration. A manual configuration decision makes no claim about measured performance.

## Decision

Give the owner a diff against the current active revision. Include every changed file, including removed references. Bind the comparison digest to the project, generation, base, source, mode, draft token, candidate and diff. Check the exact comparison again inside the activation transaction. A saved draft from an older revision requires review against today's active factory.

Record a manual change or restoration with the local owner, timestamp, reviewed digest, previous revision, new revision and generation. First activation follows the initial binding rules. Use a new generation when returning to an earlier revision, even if the content digest repeats. Allow a restore only for a previously active snapshot. An imported candidate can be reviewed as a manual change. Generated suggestions continue through Improve and its evidence checks.

## Consequences

Running work keeps its original revision. Generation changes invalidate open comparisons and stop dispatch for schedules bound to the old generation. Restoring a prior revision leaves later history intact. A manual activation provides no automated evidence of improvement. The existing undo action remains specific to the latest eligible evidence-backed approval.

[Iteration 22](../plans/22-manual-activation.md) · [Activation contract](../specs/08-revisions.md#rev-4-manual-activation-and-restore)
