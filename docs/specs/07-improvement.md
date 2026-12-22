# Proposals and replay

[Documentation](../README.md) · [ADR 0007](../adr/0007-shadow.md) · [ADR 0008](../adr/0008-experiments.md) · [ADR 0009](../adr/0009-activation.md)

The [Improve view](01-product.md#ui-4-improve) connects discovery, paired results and production follow-up. The improvement worker reads evidence and drafts one bounded change. Only the owner can activate a revision. Start with the shadow threshold and one builder instruction.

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
| Builder instructions or scoped skill | Paired executions on held-out tasks | Owner approval after an eligible benchmark |
| Foreman routing or worker model | Paired trials with model and cost constraints | Later adapter work |
| Project `AGENTS.md` or check code | Show an advisory diff | Separate project review |
| Gate authority, isolation, secrets, evaluator rubric or experiment limits | Independent design review | Excluded from automatic proposals |

## IMP-3 Comparison protocol

Before evaluation, freeze discovery IDs, disjoint holdout IDs, task family, baseline and candidate manifests, metric, improvement target, allowed regressions, minimum pairs, repetitions, cost ceiling and timeout. Reject duplicate tasks or variants of the same bug across both groups. Require an explicit project protocol. Without one, show exploratory results only.

A confirmed check regression blocks promotion even if the primary score improves. For behavior changes use an independently measured outcome such as the fraction of tasks passing every hidden acceptance test. Keep live owner acceptance as a follow-up metric.

For a threshold, use the same stored numeric score and unknown-label exclusions for both policies. Compare false positives, good changes held and recommendation volume. Include the exact task IDs that changed sides.

For behavior changes, validate the upstream suite and its complete task list. Each task fixes a 40-character commit SHA, original request, environment, allowed inputs and independent acceptance tests. Run both arms in separate clean copies. Alternate execution order. Hide arm identity and discovery labels from the evaluator. Freeze models except for the declared change. Store all failures, missing pairs and actual cost. A benchmark cannot publish, contact production services or enter the training cohort.

Open Factory suite variants cover model and agent runtime choices. Herdr runs [two named builder configurations](#configuration-comparisons) or compares complete factory revisions by running the same suite twice. Keep the revision extension separate from upstream fields.

## IMP-4 Eligibility

A comparison is eligible only if the frozen protocol is complete, the minimum paired sample is met, the primary target is met and all limits hold. Missing required costs, incomplete trials or inconsistent repeats produce an inconclusive report. A confirmed guardrail violation blocks activation. Show every regression even when a protocol allows it. Preserve prior comparisons. A changed candidate requires fresh evidence on unseen cases.

For an illustrative threshold test, require at least 20 held-out pairs, two fewer false positives, no additional good holds and no increase in check failures. These values demonstrate the mechanism. They have no statistical guarantee and do not set a global default.

The [synthetic replay](../../src/improve/replay.test.ts) has nine recommendations and two defects at 8.8. At 9.1 one history catches both defects. The other catches neither and holds two good changes. Both samples fall below the illustrative minimum.

## Iteration 07 protocol

The current adapter investigates only `x-herdr.shadowThreshold`. The CLI and panel group first reviewed production candidates by project, revision, evaluator and task type. Normalize reason text with Unicode NFKC, lowercasing, punctuation removal and whitespace folding. Show the matching fraction among the latest 100 distinct eligible tasks, plus unknown outcomes and missing scores. The suggestion fingerprint covers project, revision, evaluator, task type, reason and proposed threshold change.

```mermaid
sequenceDiagram
    participant O as Owner
    participant I as Improve
    participant S as Local store
    O->>I: Draft against a pattern
    I->>S: Read pinned files and existing task identities
    I->>I: Change one scalar and validate temporary factory
    I->>S: Freeze draft, protocol and discovery population
    O->>I: Compare after later decisions
    I->>I: Exclude duplicates, related cases and gaps
    I->>S: Save both decisions for each pair and result digest
    I-->>O: Show changed cases and regressions
    opt Reject
        O->>I: Submit rationale
        I->>S: Archive rejection and suppress repeated suggestion
    end
```

An explicit protocol applies to one draft in the current project. An optional integer `observationWindow` sets the size of the [production follow-up](08-revisions.md#follow-up) and must be at least `minPairs`. The following example is available with `--illustrative`. The same JSON is accepted through `--protocol` on stdin.

```json
{
  "metric": "falsePositives",
  "minPairs": 20,
  "minReduction": 2,
  "maxExtraHolds": 0,
  "maxCheckRegressions": 0,
  "repetitions": 1,
  "costCeilingUsd": 0,
  "timeoutMs": 5000
}
```

Each comparison uses the same stored labels and numeric scores in both arms. Threshold replay costs zero model dollars and runs once. Both arms share the same check evidence. A new recommendation is made at or above the supplied threshold. The decision table records the logical task, run, gate, candidate, evidence digest, score and both recommendations.

Reserve all current cohort identities at draft time, including open tasks. Exclude later cases sharing a normalized task description or case-insensitive Bug ID with a reserved or previously selected case. Different wording without a shared ID may escape detection. Later reports for one proposal accumulate its eligible cases. A fresh draft reserves earlier evidence again. Historical comparisons remain inspectable.

Without an explicit protocol a result stays exploratory. A breached regression limit blocks the result. Too few pairs or a timeout produces an inconclusive result. A complete replay below the improvement target misses the target. Meeting every condition permits eligibility only. A separate [owner decision](08-revisions.md) can activate the latest eligible comparison.

## Iteration 08 benchmarks

```mermaid
flowchart TD
    Imports[Two imported revisions] --> Diff{One builder change?}
    Diff -->|No| Reject[Reject before launch]
    Diff -->|Yes| Pin[Verify suite, local commits and discovery split]
    Pin --> Plan[Freeze protocol and trial order]
    Plan --> Run[Build in a clean sandbox]
    Run --> Judge[Run frozen checks and hidden acceptance tests]
    Judge --> Save[Append trial evidence]
    Save -->|Next slot| Run
    Save -->|Complete or budget exhausted| Report[Compare stable pairs]
    Run -->|Cancel| Stop[Stop owned child and retain evidence]
    Stop --> Report
    Report --> Review[Inspect in Improve or CLI]
```

Compare one builder worker body, external stage prompt under `stages/` or worker-local skill body. Keep all other files, frontmatter and resolved settings fixed. Baseline and candidate revision digests address the exact imports. The plan records the before and after text, undo revision, task family, declared discovery cases, reserved IDs, ordered slots, judge and input digests, configured harness and actual offline environment.

Reject overlap by normalized ID, request or stable bug ID. Reserve all project delivery requests and declared discovery cases. Reserve held-out cases from earlier plans with a different revision pair, including canceled plans. Reworded variants need shared bug IDs. Neither arm sees the judge. The judge receives no discovery labels, instructions or arm identity.

Score a task once when both arms have the scheduled number of consistent results. Alternate which arm starts across tasks and repetitions. A win changes acceptance from fail to pass. A loss changes it from pass to fail. A tie leaves it unchanged. The gain is wins minus losses divided by complete, consistent pairs. A gain of 0.5 means 50 percentage points. The example values demonstrate the mechanism on two tasks.

The report shows missing slot numbers, mixed repeats and check regressions. Confirmed check regressions, excess losses or an exceeded cost ceiling block eligibility. Missing evidence, timeouts, exhausted trial budgets and insufficient pairs are inconclusive. A complete experiment without a protocol stays exploratory. Otherwise the gain must reach `minGain` for eligibility. The offline adapter spends zero model dollars. A canceled experiment preserves all available results. An eligible experiment can be reviewed for approval when its baseline was active at launch and the generation still matches. Only the owner can change the binding.

## Configuration comparisons

`benchmark compare ID SUITE` runs the suite's [two named configurations](04-factory.md#named-configurations) on the active revision. Both arms use the same instructions, commits, checks and trial order. Improve → Experiments and `benchmark plan SUITE` show the expected trials, trial limit, timeout and cost ceiling without saving or running anything.

Every trial records its worker, configuration name, revision and harness, the judge with its digest and the starting commit. A configuration trial whose record differs from the frozen plan counts as missing. Trials saved before this change have no provenance and stay readable.

Stop before the next trial once the trial limit or a nonzero cost ceiling is reached, or when a cost is unknown. Report remaining slots as missing. The offline builder makes no model requests, so its results describe the frozen fixture and do not measure the named models.

The holdout rules above still apply. After the factory or its configurations change, a new comparison needs unseen tasks.

These results stay out of production quality and training evidence. An `eligible` verdict means the protocol was met. It offers no approval because both arms share a revision. To use a configuration, edit the builder in Factory, then save and activate. See [ADR 0051](../adr/0051-evaluation-scopes.md).

## Live comparisons

`benchmark live` runs the same two configurations with their real Codex models. The offline adapter stays the default for every other command. The owner reviews `benchmark live plan`, then approves its digest with a trial limit and a token limit. A changed plan, sign-in method or Codex version needs a new approval.

Save a claim before each request. Record input, cached and output tokens with the provenance of every trial. Stop at either limit or at the first unknown token count. A claim without a saved answer moves the comparison to `inspection` and is never sent again. Grade the edits with the same checks and hidden acceptance tests as an offline trial. The model never receives those tests or the success criteria.

Improve lists live comparisons in their own section. They carry no verdict or approval and stay out of offline comparisons, activation and quality reports. See [ADR 0053](../adr/0053-live-trials.md).

## Generated changes

[ADR 0013](../adr/0013-generation.md) defines the permitted instruction set. Only factories with a compatible offline benchmark expose generation. The owner selects a suite and either its discovery group or a qualifying production pattern. A fresh experiment ID identifies each comparison. Only one builder body or builder-scoped skill can change. Keep the skill frontmatter, task definitions, tests, model and evaluator fixed.

```mermaid
flowchart LR
    P[Repeated production defect] --> R[Choose fixed guidance]
    D[Suite discovery cases] --> R
    R --> C[Pin one edit]
    C --> T[Compare on held-out cases]
    T -->|Ineligible| E[Retain evidence]
    T -->|Eligible| G[Owner review]
    G -->|Approve| A[Activate for future runs]
    G -->|Reject| E
    A --> M[Monitor quality and allow undo]
```

`improve suggestions` lists evidence IDs and proposed text. `improve experiment ID SUITE SOURCE [TARGET]` generates, validates and measures a change. A scheduled experiment pins the same edit before enablement. The owner can inspect the diff in Improve. A scheduled comparison has no activation authority.
