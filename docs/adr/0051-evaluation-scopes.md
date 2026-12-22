# 0051 Compare two builder configurations and score exact results

Accepted on 2026-12-22 for [Phase 46](../plans/46-evaluation.md), after the owner confirmed the scope. Extends [ADR 0008](0008-experiments.md), [runner requirements](0049-runner-requirements.md) and [shared components](0050-shared-components.md).

## Context

Open Factory scorers can target the whole task, blueprint stages or workers. A benchmark suite can declare a matrix of worker configurations. The local runtime supported one task scorer and comparisons between two factory revisions. A larger matrix multiplies trials and, with a live adapter, cost.

## Decision

Resolve several uniquely named scorers. Each targets the task, named stages or named workers. A scoped score identifies the stage, worker, attempt and evidence digest it judged. Score the last output of each targeted stage when the owner closes the run. Key each score by run, scorer version and target so repeated events add nothing. Reports count a logical task once per scorer and target, using the latest run.

The local `herdr-checks-v1` judge covers the task and Build results. Other stages have no independent check evidence and need a scorer model.

Let a suite declare exactly two named configurations. They vary only the builder's model or harness and run on the active revision, with the same pinned tasks, instructions, checks and limits. The first is the baseline. Reject every other combination while resolving the factory, before a trial can start.

Show the expected trials, trial limit, timeout and cost ceiling in Improve and `benchmark plan`. The owner starts the comparison with a separate command. Stop before another trial once a limit is reached or a cost is unknown.

Keep the offline adapter. It passes the configured harness to the suite's frozen builder program and makes no model requests. A configuration comparison never carries an approval. The owner applies a result by editing the builder and activating that change.

## Consequences

Existing single-scorer factories keep their revision digests. Stored experiments and their approvals remain valid. No database migration is needed because scoped scores use the existing event table with a different subject.

Offline results show how the fixture behaves for each configuration. They do not measure the named models. [Phase 48](../plans/48-live-trials.md) proposes a live trial adapter with measured costs. Three or more configurations, reviewer or foreman variants, whole-task suites and correctness-scorer overrides remain explicit diagnostics.

The offline builder cannot enforce runner or hook requirements. A factory that declares them cannot start a comparison, and Improve offers no start command. Scorers and targets from [pinned shared components](0050-shared-components.md) resolve like local ones. Their files stay read-only.
