# ADR 0008. Compare changes on held-out work

Accepted for threshold replay and offline behavior benchmarks on 2026-12-16.

## Context

The same baseline precision can hide opposite effects of a higher threshold. Prompts can also overfit the failures that inspired them.

## Decision

Split discovery and evaluation by task. Replay score rules on frozen evidence. Rerun behavioral changes on paired pinned tasks. Freeze checks, judge, budgets and promotion criteria before evaluation.

Reserve all existing production tasks in the evaluation cohort when a draft is created. Freeze the protocol at that point. On each comparison, use all eligible later first candidates of the same task type, factory revision and evaluator. Exclude matching logical tasks, normalized requests and supplied bug IDs. A stable bug ID allows the owner to link variants whose wording differs.

Use a bounded increase of 0.3, capped at 10, as the first hypothesis from the factory example. Reconstruct the pinned factory in a disposable directory and validate the changed YAML with the ordinary importer. Persist a diff and digest without registering or binding the candidate. Rejection suppresses the fingerprint until new supporting tasks appear.

### Iteration 08 decision

Use two imported revisions and one suite with a frozen offline Node builder. The owner supplies a builder module, hidden Node tests and explicit resource limits in the factory. The comparison accepts a single change to builder instructions or a scoped skill body for comparison. The coordinator supplies a disposable copy of the declared modules from local Git objects. It runs the builder and judge in separate sandboxed processes with no network or credentials. Benchmark trials never enter the delivery or improvement event streams.

The CLI owns the bounded local processes. It stores the order before launch and records each result separately. Cancellation targets that experiment through the local database. A changed revision pair needs unseen tasks. Only the recorded environment can claim the measured gain.

## Alternatives considered

A hosted model would require outbound access, a credential and a reliable spend limit. The offline adapter keeps the no-production-access guarantee and limits the generality of the result. Choosing cases by hand after seeing the scores would allow favorable selection. Live edits expose future work before comparison. Reusing discovery tasks as proof inflates expected gains.

## Consequences

Offline comparisons consume local CPU time. Inconclusive results stay in shadow. Revisit sample requirements using measured variance and project risk.

## Affected specifications

[Core execution and recovery](../specs/02-runtime.md) · [Factory configuration](../specs/04-factory.md) · [Shadow scoring and quality metrics](../specs/06-quality.md) · [Proposals and replay](../specs/07-improvement.md)
