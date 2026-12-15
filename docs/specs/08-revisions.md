# Activation and rollback

[Documentation](../README.md) · [ADR 0002](../adr/0002-storage.md) · [ADR 0005](../adr/0005-trust.md) · [ADR 0009](../adr/0009-activation.md)

A revision is an immutable factory snapshot. The active pointer chooses which snapshot a new run receives. Activation affects one bound project on one machine.

```mermaid
sequenceDiagram
    actor Owner
    participant CLI
    participant Store
    participant Run
    Owner->>CLI: Approve exact proposal and comparison
    CLI->>Store: Check base generation and evidence
    alt Current and eligible
        Store->>Store: Commit decision and active revision
        Store-->>Owner: Show new revision and undo target
        Run->>Store: Create next run
        Store-->>Run: Pin new revision
    else Stale or incomplete
        Store-->>Owner: Keep current revision and explain conflict
    end
    Owner->>CLI: Undo current activation
    CLI->>Store: Restore prior pointer and append event
```

## REV-1 Import and pinning

Import a validated factory into private immutable storage. The owner selects the initial revision during binding. Show imported source, active revision and any differences. Editing the source tree never mutates an existing revision. Subsequent imports use an explicit owner action. Any active pointer change increments the generation.

Assign the active revision when the create-run transaction commits. Queue time determines the revision. Never change a queued, paused or running task after a switch. Revalidate current machine permissions at dispatch and pause if the snapshot now requires unavailable capabilities.

## REV-2 Approval

Present the exact diff, cases, protocol, baseline and candidate results, regressions, projected cost and prior revision. An approval binds the project, base generation, base digest, proposal digest, comparison digest and owner. Recheck eligibility and artifact availability inside the serialized decision operation.

Commit the decision, history entry, active pointer and request receipt together. A crash leaves either the old state or the complete new state. Stale proposals require a new comparison on the current base. A duplicate approval returns the original receipt. A competing rejection cannot overwrite it. A rejection requires a reason and makes no pointer change.

## REV-3 Follow-up and undo

Show comparable post-activation outcomes alongside the prior cohort. Preserve project, task type and evaluator version. Use the approved protocol's observation window and regression limits. Keep status pending until the minimum sample arrives. Flag regressions with the affected cases. Leave rollback under owner control.

Undo compares the expected current generation, revalidates the previous revision and appends a new activation referencing the original. Show an explicit conflict if a later revision is active. A missing prior snapshot disables undo and shows the missing digest. Never revert project commits or delete prior measurements.

## Acceptance

Queue run A on revision 1. Approve revision 2 and create run B. Undo and create run C. The pinned revisions must be 1, 2 and 1. Repeat the approval request after undo. It returns its original receipt and leaves the active pointer unchanged.
