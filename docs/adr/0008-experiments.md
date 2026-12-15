# ADR 0008. Compare changes on held-out work

Status is proposed. Recorded on 2026-12-15.

## Context

The same baseline precision can hide opposite effects of a higher threshold. Prompts can also overfit the failures that inspired them.

## Decision

Split discovery and evaluation by task. Replay score rules on frozen evidence. Rerun behavioral changes on paired pinned tasks. Freeze checks, judge, budgets and promotion criteria before evaluation.

## Alternatives considered

Live edits expose future work before comparison. Reusing discovery tasks as proof inflates expected gains.

## Consequences

Comparisons cost time and tokens. Inconclusive results stay in shadow. Revisit sample requirements using measured variance and project risk.

## Affected specifications

[Shadow scoring and quality metrics](../specs/06-quality.md) · [Proposals and replay](../specs/07-improvement.md)
