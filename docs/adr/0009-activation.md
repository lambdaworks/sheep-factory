# ADR 0009. Activate immutable local revisions with owner consent

Accepted on 2026-12-16 for iteration 09.

## Context

A proposal can become stale while another change ships. Existing runs need stable inputs.

## Decision

Make approval and the active revision switch one local transaction. Compare the base and evidence digests. Keep history and support an explicit undo. Restrict proposals to allowed targets.

Only the local owner can switch revisions. Bind the decision to the project, current digest and generation, exact proposal and comparison, candidate and account. Return an existing receipt before checking the current pointer. A serialized rejection closes its proposal without moving the pointer. One undo can restore the immediately preceding usable revision. A later switch invalidates the earlier undo.

Rebuild a shadow threshold candidate from the stored baseline and register it without recording a temporary import path. Recheck the latest replay and its evidence. For a builder instruction or scoped skill, verify the imported pair, pinned task inputs, judge, comparison and offline environment again. Earlier benchmark plans without an active generation need a fresh comparison.

Freeze comparable prior outcomes at approval. Follow the latest labeled production cases of the approved generation, task type and evaluator. Use the protocol's observation window or its minimum pair count by default. Track extra good holds against the old threshold. For builder changes, use confirmed production defects as a conservative alert against the loss allowance. An offline result cannot predict live model performance. Alert the owner and preserve the choice to undo.

## Alternatives considered

Editing files in place mixes old and new behavior. Opening an external pull request for every experiment expands the initial scope.

## Consequences

The local active revision can diverge from the imported tree. Display both digests. Revisit export and team review when shared factories become a requirement.

## Affected specifications

[Proposals and replay](../specs/07-improvement.md) · [Activation and rollback](../specs/08-revisions.md)
