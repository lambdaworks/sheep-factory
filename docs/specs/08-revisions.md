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

## Iteration 09 execution contract

The [walkthrough](../guide.md#approve-and-undo-a-local-change) covers Desktop and JSON. [Decision envelopes](03-storage.md#panel-bridge) carry the reviewed digests. A threshold proposal digest covers the exact patch and protocol. A benchmark uses its plan digest as the proposal and the full result digest as the comparison. Compare the expected generation even when rollback has restored an earlier digest.

```mermaid
flowchart TD
    Request[Owner request] --> Known{Saved request ID?}
    Known -->|Same request and actor| Receipt[Return original receipt]
    Known -->|Different payload| Conflict[Report conflict]
    Known -->|New| Lock[Check decision under the writer lock]
    Lock -->|Stale or missing evidence| Conflict
    Lock -->|Reject with reason| Closed[Archive decision and keep binding]
    Lock -->|Eligible approval| Switch[Commit pointer, history and receipt]
    Lock -->|Undo latest approval| Switch
    Switch --> Queue[Pin revision and generation on new runs]
    Queue --> Observe[Compare production outcomes]
    Observe -->|Regression| Alert[Show affected cases to owner]
```

### Revalidation

- Threshold approval reconstructs the candidate from frozen files and verifies the sole scalar edit, original protocol and latest eligible replay. New holdout evidence requires a new comparison. The coordinator stores generated factory objects privately. The latest source import remains visible separately.
- Benchmark approval revalidates the allowed builder edit, original environment, ordered trial outcomes and Git inputs. An inactive baseline or pre-generation plan remains viewable. Run again against the active revision to make a new proposal.
- Dispatch checks the pinned adapter, stored files, executable permissions and applicable harness credential. A missing capability pauses the delivery for inspection. Resume retries the checks using the pinned revision.
- Undo verifies the prior snapshot and increments the generation. The current approval stays in history. Undoing the undo requires a new proposal and owner decision.

### Follow-up

Both protocols accept an optional integer `observationWindow` at least as large as `minPairs`. Omission uses `minPairs`. Record the prior window at approval and display it beside the latest comparable production cases of the new generation. The benchmark task family must match the production task type. Exclude demos, offline trials, duplicate logical tasks, unknown labels and missing check results. Threshold follow-up also requires an on-time score under the pinned evaluator and threshold.

Stay pending until `minPairs` comparable tasks arrive. Report accepted counts and failed checks. For thresholds also show false positives and good changes held. Flag good changes that only the new threshold held above `maxExtraHolds`. For builder edits flag owner-confirmed defects above `maxLosses`. Any failed check exceeds the zero-check-regression allowance. These are observation alerts. They never approve a patch or trigger an automatic rollback.

## REV-4 Manual activation and restore

An owner can edit a snapshot or select a stored import. Show the complete unified diff against the active revision, or against the starting import during setup. A reviewed restoration uses a previously active snapshot and the current generation. An unchanged or invalid candidate cannot switch the binding. Block a diff above 2 MiB to avoid presenting a partial review.

```mermaid
sequenceDiagram
    participant Owner
    participant Panel
    participant Factory
    participant Store
    Owner->>Panel: Review draft or stored revision
    Panel->>Factory: Source, base, generation, edits and token
    Factory->>Store: Read verified snapshots
    Factory-->>Panel: Candidate, complete diff and comparison digest
    Owner->>Panel: Activate or restore
    Panel->>Factory: Reviewed input and both digests
    Factory->>Store: Begin transaction and check receipt
    Factory->>Factory: Revalidate inputs and reproduce comparison
    alt Same comparison and generation
        Factory->>Store: Register files, switch binding, record event and receipt
        Store-->>Panel: Committed generation
    else Changed or unavailable
        Factory->>Store: Roll back
        Factory-->>Panel: Require a fresh review
    end
```

Use the initial binding path for unbound projects. On a later switch, record the local actor and time, previous and new digests, generation, source and reviewed comparison. Each restore advances the generation. Replaying an identical request returns the original receipt. Consume the matching draft on activation. Reviewing a stored import or restoring an earlier configuration leaves any separate saved draft intact.

Existing deliveries retain their frozen revisions. A stale schedule cannot dispatch. Manual changes and restorations do not create an improvement verdict or observation cohort. See [ADR 0023](../adr/0023-manual-activation.md).

## REV-5 Repository saves

Require a folder in this checkout for every activation. Before binding, verify its files against the imported revision. For edits made during setup, verify the original files, write the reviewed changes and bind the resulting revision in the same receipt transaction. External imports remain available for inspection and comparison. A subsequent import cannot redirect writes. Compare the current files with the draft source and show the proposed changes against disk. When the disk differs from the active snapshot, also show what activation changes. Ignore branch names and commit IDs for file comparisons. A change in path or content invalidates an outstanding save.

**Save only** records the files and consumes the matching edit draft without switching the binding. History can activate the validated files after a fresh review. **Save & activate** verifies the written revision before switching. Recheck the exact base, generation, draft token, files, choices and candidate at confirmation. Apply this review to restores, Improve approvals and undo. Preserve pending decision evidence for a separate activation and revalidate eligibility before approving. Leave queued runs pinned.

On interruption, [recover under the receipt lock](../adr/0042-repository-saves.md). If no receipt committed, roll back owned writes, preserve intervening edits and offer a new review. A committed receipt retains the verified files. Never activate a partially written tree.

## REV-6 Committed factory

Follow the factory folder in `HEAD`. Resolve a changed folder from the commit, not the working tree, and activate its revision as a new generation with a `commit` record. Keep schedules and event grants whose definition is unchanged. Hold commits that change write permissions and hooks, checks, shared components, automations, webhooks, the repository or worker roles and harnesses for owner review, and refuse new runs until then. A local activation lasts until the next commit that changes the folder. A one-off draft run may use the files on disk without activation. Leave draft runs out of quality and Improve evidence. See [ADR 0054](../adr/0054-committed-factory.md).
