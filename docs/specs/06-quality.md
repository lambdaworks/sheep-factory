# Shadow scoring and quality metrics

[Documentation](../README.md) · [ADR 0007](../adr/0007-shadow.md) · [ADR 0008](../adr/0008-experiments.md)

A shadow recommendation predicts whether the owner would accept a candidate as-is. It has no authority to skip review. Save the prediction before the decision and reveal it afterward.

```mermaid
flowchart LR
    Candidate[Frozen candidate] --> Judge[Shadow scorer]
    Candidate --> Owner[Owner review]
    Judge --> Blind[Sealed prediction]
    Owner --> Label[Disposition and reason]
    Blind --> Match{Same candidate and on time?}
    Label --> Match
    Match -->|Yes| Pair[Eligible pair]
    Match -->|No| Gap[Coverage gap]
    Pair --> Metrics[Quality view]
    Gap --> Metrics
```

## QA-1 Scoring

Score completed delivery tasks, stages or workers with uniquely named upstream scorers. Validate a unique name, nonempty rubric, one target, distinct labels on both sides of the passing score and sampling rate between 0 and 100. Store scorer version, model, inputs, rubric, label, numeric value, rationale, latency and available cost.

For the pre-decision prediction, use a separate Herdr shadow evaluator on frozen candidate evidence. This allows a score before task completion. Exclude future owner decisions and later attempts. A completed-task scorer can assess efficiency and test quality afterward. Its result cannot retroactively become a prediction.

Apply a stable sample by task and scorer version. A score at or above the configured threshold recommends acceptance. Record thresholds and scale with the score. A timeout, invalid label or late result leaves an explicit gap. Never delay an owner decision for a score. Use event order to settle races.

## QA-2 Labels and cohorts

Identify first attempts by logical task across retries. Use the first presented candidate for shadow metrics. A task whose earlier builder attempt failed cannot count as first-pass success. Separate benchmark runs and synthetic fixtures from production.

| Owner evidence | Label |
| --- | --- |
| Accepted unchanged | Good |
| Rework or discard for a confirmed defect | Needs correction |
| Scope change, unrelated discard, cancellation, missing reason | Unknown, with a reason |

Track later regressions as linked events. Preserve the original prediction and decision. Group by project, task type, revision, evaluator version and UTC time window. Show raw counts. Use the same eligible cohort on each side of a comparison.

## QA-3 Measures

| Measure | Calculation |
| --- | --- |
| First-pass acceptance | Labeled tasks accepted on builder attempt one without prior failure divided by labeled tasks |
| Shadow coverage | Eligible first-candidate pairs divided by all tasks with a presented first candidate |
| Precision | Good recommendations divided by recommendations with known labels |
| False positives | Recommended candidates needing correction, with the recommendation count |
| Good changes held | Good candidates the evaluator held, with all good candidates as denominator |
| Agreement | Correct recommendations plus correct holds divided by eligible pairs |
| Cost per accepted task | Known cost of all attempts in the cohort divided by accepted tasks, with cost coverage |
| Review time | Median elapsed time between opening the gate and recording a disposition |

Display unavailable ratios for zero denominators. Mark partial cost figures as incomplete. Show failed runs without a candidate, unknown labels, unsampled tasks and late judgments separately. Every metric links to the contributing tasks.

## Acceptance

For two good recommendations, one bad recommendation, one good hold and two correct holds, precision is 2/3 and agreement is 4/6. A seventh candidate with a late score lowers coverage to 6/7. Replaying a duplicate receipt leaves all counts unchanged.

## Iteration 06 implementation

The local `checks-v1` evaluator awards three points for reproducing the failure, four for a passing candidate suite, two for zero blocking findings and one for zero review notes. Without a base comparison the passing suite carries all seven check points. An empty suite earns no check points. This starting rubric weights check evidence most heavily and makes the example threshold of 8.8 require both successful checks and a clear blocking review. The weights are uncalibrated. An owner must still decide every patch.

Sample by hashing the project, logical task and scorer version. Store the input facts, sample key, version, threshold, scale, rationale, UTC timestamp and elapsed milliseconds. A prediction after the disposition is late even if the timestamps match. The public report omits all shadow fields for an open review. Blinding applies to application responses. A local database administrator can read the underlying events.

```mermaid
sequenceDiagram
    participant D as Delivery
    participant S as SQLite
    participant O as Owner
    participant Q as Quality
    D->>S: Commit frozen gate
    par Independent score
        D->>S: Append prediction at current delivery version
    and Owner review
        O->>S: Commit decision and reason
    end
    Q->>S: Read first gate, prediction and disposition
    alt Gate open
        S-->>Q: No prediction fields
    else Decision precedes score
        S-->>Q: Coverage gap
    else Known label and on-time score
        S-->>Q: Eligible comparison
    end
```

The CLI and Desktop use the same [report](../../src/quality/report.ts). Filter by project checkout, task type, revision prefix, evaluator and inclusive UTC start dates. Production and test fixture (demo) runs are separate. Offline benchmarks have a dedicated [comparison report](07-improvement.md#iteration-08-benchmarks) in Improve. They contribute no delivery events or quality labels. A linked replacement retains its logical task key and prior builder failures. Each run contributes its own costs to its start-date window. Median review time covers all decided gates. Later corrections remain separate from original labels.

The built-in `herdr-checks-v1` task classifier marks a task clean only on the first attempt with a passing nonempty suite, no blocking findings and a reproduced failure when a base comparison exists. Other task models require an explicit opt-in and a Codex delivery. The coordinator schedules one background Core job. Limit the prompt to 64 KiB, the invocation to the shorter of 30 seconds and the stage limit, and the request to a 60-second window. Missing provider costs stay unknown until the owner records a total. A timeout, unavailable worker, invalid classification or disabled scorer leaves the owner decision intact.

## Scoped results

A [stage or worker scorer](04-factory.md) runs when the owner accepts or discards a delivery. It scores the last output of each targeted stage. A worker target covers every stage that worker completed. The score records the stage, worker, attempt and evidence digest. Skipped stages produce no score. Named read-only reports are not scored.

Sample each stage separately using the logical task, stage and scorer version. A rate of 0 records `unsampled` and 100 always scores. A retry keeps the same sampling decision. The key covers the run, scorer version and target, so a repeated event cannot add a score. The report's `scorers` list counts each logical task once per scorer and target, using the latest run. It keeps results without a score visible and leaves the pass rate empty when nothing was scored.

For Build, `herdr-checks-v1` marks the final output clean when the suite passes, a regression test reproduces the failure where a base comparison exists and the review has no blocking findings. Earlier attempts affect only the task score. A model scorer receives the rubric, labels, task, selected output and check facts. It uses the same opt-in and limits as the task scorer and makes one request per result.

## Monthly trends

Group the filtered report by UTC start month. Reuse the report's first-pass and agreement calculations and preserve numerator and denominator lists. Show the latest six populated months in the native panel. Display an em dash when no labeled cases qualify. The CLI exposes the full series as `trend`.

## Desktop drill-down

Show first-pass acceptance, agreement and false positives with selectable numerators and denominators. Desktop shows production deliveries only. Default to all dates. **Last 30 days** sets an inclusive UTC range ending today. Show the selected scope even when Filters is collapsed.

A proposal opens Quality with its full revision, task type and known evaluator. Before approval use the base. After approval use the approved revision, including when it was later undone. Clear prior dates and metric selections when following this link. Quality covers matching deliveries across generations. The proposal's production follow-up uses its own generation and observation window.
