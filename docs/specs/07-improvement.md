# Proposals and replay

[Documentation](../README.md) · [ADR 0007](../adr/0007-shadow.md) · [ADR 0008](../adr/0008-experiments.md) · [ADR 0009](../adr/0009-activation.md)

The improvement worker reads evidence and drafts one bounded change. Only the owner can activate a revision. Start with the shadow threshold and one builder instruction.

```mermaid
flowchart TD
    Outcomes[Distinct labeled tasks] --> Pattern[Group repeated reasons]
    Pattern --> Draft[Draft one change]
    Draft --> Freeze[Freeze protocol and holdout]
    Freeze --> Kind{Change type}
    Kind -->|Threshold| Replay[Replay saved predictions]
    Kind -->|Behavior| Rerun[Run paired benchmarks]
    Replay --> Compare[Compare paired results]
    Rerun --> Compare
    Compare -->|Missing or mixed evidence| Collect[Collect new cases]
    Collect --> Freeze
    Compare -->|Regression| Archive[Archive comparison]
    Compare -->|Criteria met| Owner[Owner decision]
    Owner -->|Approve| Active[New local revision]
    Owner -->|Reject| Archive
    Active --> Outcomes
```

## IMP-1 Discovery

Group by project, task type, revision and normalized reason. Count distinct task IDs once per reason. Display the eligible population, affected fraction, examples, counterexamples and missing labels. The proposed starter rule flags ten distinct failures with the same reason in the last 100 eligible tasks. A single false positive can open a manual investigation. Neither rule proves a remedy.

Use a stable fingerprint of scope, base revision, reason and candidate diff. Merge duplicate observations. After rejection suppress the same suggestion until new linked evidence arrives. Keep the rejection rationale visible.

## IMP-2 Proposal

Store a title, diagnosis, supporting and contradictory task IDs, precise target, base revision, patch, candidate digest, expected effect, cost risk, comparison protocol and undo target. Validate the resolved candidate with the same importer used for live runs.

| Change | Evaluation method | Initial authority |
| --- | --- | --- |
| Shadow threshold | Replay frozen scores and labels | Local proposal |
| Builder instructions or scoped skill | Paired executions on held-out tasks | Local proposal after benchmark support |
| Foreman routing or worker model | Paired trials with model and cost constraints | Later adapter work |
| Project `AGENTS.md` or check code | Show an advisory diff | Separate project review |
| Gate authority, isolation, secrets, evaluator rubric or experiment limits | Independent design review | Excluded from automatic proposals |

## IMP-3 Comparison protocol

Before evaluation, freeze discovery IDs, disjoint holdout IDs, task family, baseline and candidate manifests, metric, improvement target, allowed regressions, minimum pairs, repetitions, cost ceiling and timeout. Reject duplicate tasks or variants of the same bug across both groups. Require an explicit project protocol. Without one, show exploratory results only.

A confirmed check regression blocks promotion even if the primary score improves. For behavior changes use an independently measured outcome such as the fraction of tasks passing every hidden acceptance test. Keep live owner acceptance as a follow-up metric.

For a threshold, use the same stored numeric score and unknown-label exclusions for both policies. Compare false positives, good changes held and recommendation volume. Include the exact task IDs that changed sides.

For behavior changes, validate the upstream suite and its complete task list. Each task fixes a 40-character commit SHA, original request, environment, allowed inputs and independent acceptance tests. Run both arms in separate clean copies. Alternate execution order. Hide arm identity and discovery labels from the evaluator. Freeze models except for the declared change. Store all failures, missing pairs and actual cost. A benchmark cannot publish, contact production services or enter the training cohort.

Open Factory suite variants cover model and agent runtime choices. Herdr compares complete factory revisions by running the same suite twice. Keep this extension separate from upstream fields.

## IMP-4 Eligibility

A comparison is eligible only if the frozen protocol is complete, the minimum paired sample is met, the primary target is met and all limits hold. Missing required costs, incomplete trials or inconsistent repeats produce an inconclusive report. A confirmed guardrail violation blocks activation. Show every regression even when a protocol allows it. Preserve prior comparisons. A changed candidate requires fresh evidence on unseen cases.

For an illustrative threshold test, require at least 20 held-out pairs, two fewer false positives, no additional good holds and no increase in check failures. These values demonstrate the mechanism. They have no statistical guarantee and do not set a global default.

The [synthetic replay](../../experiments/shadow.mjs) has nine recommendations and two defects at 8.8. At 9.1 one history catches both defects. The other catches neither and holds two good changes. Both samples fall below the illustrative minimum.
