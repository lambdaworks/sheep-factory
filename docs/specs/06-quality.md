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

Start with one upstream task scorer on completed delivery tasks. Validate a unique name, nonempty rubric, one target, distinct labels on both sides of the passing score and sampling rate between 0 and 100. Store scorer version, model, inputs, rubric, label, numeric value, rationale, latency and available cost.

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
