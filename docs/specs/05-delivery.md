# Delivery and owner review

[Documentation](../README.md) · [ADR 0004](../adr/0004-execution.md) · [ADR 0005](../adr/0005-trust.md) · [ADR 0006](../adr/0006-gates.md)

The first complete workflow fixes one reproducible bug in a local worktree. The owner keeps control over the patch. The runtime enforces the approved graph and records every transition.

```mermaid
stateDiagram-v2
    [*] --> Queued
    Queued --> Scope
    Scope --> Build
    Build --> Check
    Check --> Review: candidate captured
    Review --> AwaitOwner
    AwaitOwner --> Build: rework within budget
    AwaitOwner --> Accepted: valid evidence and owner accepts
    AwaitOwner --> Discarded: owner discards
    AwaitOwner --> Exhausted: rework at limit
    Exhausted --> Discarded: close
    Accepted --> [*]
    Discarded --> [*]
```

## FLOW-1 Candidate lifecycle

| Step | Inputs and durable outputs |
| --- | --- |
| Queue | Bind task, trusted check plan, active revision and Git base. Allow one active writer per project initially. |
| Scope | Foreman records expected behavior, failing case and intended files. Pause for clarification if the acceptance case is incomplete. |
| Build | Create a separate worktree at the pinned base. Preserve prior changes during rework. Capture the reproduction, test edit and fix. |
| Check | Freeze the candidate tree including new files, deletions and modes. Run required checks on a clean materialization of that tree. |
| Review | Give a fresh read-only reviewer the task, patch, checks and acceptance case. Require structured findings, severity and evidence. |
| Await owner | Show the frozen diff and review. Capture disposition and reason. Record the outcome before revealing any shadow recommendation. |
| Accept | Preserve a local branch pointing at the reviewed tree. Record the branch and digest. Leave the original checkout and remotes untouched. |

A new review opens a new gate ID. When the owner requests rework, the reviewer session ends and the foreman dispatches a fresh builder with the prior patch and feedback.

A check failure proceeds to review with a visible failure. A missing check result blocks acceptance. Infrastructure failure follows recovery rules. The coordinator owns the local Git reference. It can prepare a private immutable candidate commit before review. A retry of branch creation verifies the existing target and never overwrites a conflicting reference.

## FLOW-2 Gate rules

A candidate digest covers the base and resulting tree. An evidence digest covers its check plan, results and reviewer output. Validate both at decision time. Recompute the worktree identity before acceptance. Changed files or revised evidence invalidate the open decision.

| Action | Preconditions | Effect |
| --- | --- | --- |
| Accept locally | Authorized owner, current gate, matching digests, all required checks green, complete review, no unresolved blocking finding | Record acceptance once and retain the exact branch |
| Rework | Current gate and actionable feedback | Increment the builder attempt and clear previous gate authority |
| Discard | Current gate and reason | Close without publication and retain evidence |
| Rework at limit | Third attempt by default | Pause exhausted. Allow discard or a separately linked replacement run. |

The foreman proposes the first applicable edge with a reason. Validate the edge against the recorded disposition. An invalid route pauses for inspection. No model can answer a human gate.

## FLOW-3 Interruptions and cleanup

Any active stage can pause for input or inspection. Preserve the previous stage and execution reference. Resume only after [reconciliation](02-runtime.md). A confirmed execution failure records a failed run. A replacement keeps the same task identity. Cancellation remains pending until writers stop. A completed gate cannot be reopened by a late worker result.

Remove only factory-owned clean worktrees after confirming all processes stopped and the owner retained or discarded the patch. Keep unexpected edits for inspection. Never force cleanup of the user's checkout.

## Acceptance

Seed a repository where a retry creates a second reminder. Verify the new regression test fails on the old behavior and passes on the candidate. Request rework for a missing offline case. Confirm the old decision cannot authorize the new candidate. Compare accepted tree hashes and verify the original branch, index and files are unchanged.
