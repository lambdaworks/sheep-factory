# ADR 0028. Scope work after launch

Accepted on 2026-12-16. Supersedes [ADR 0021](0021-file-permissions.md) and [ADR 0027](0027-run-actions.md). Revises the intake decisions in [ADR 0005](0005-trust.md) and [ADR 0015](0015-review-run.md).

## Context

The initial reminders example required a new test to reproduce a duplicate save. Applying that rule to every task forced owners to predict file names and add tests even for a documentation edit. The separate file proposal also introduced a model call before launch.

## Decision

**Start run** submits a description and acceptance criteria with the current launch settings. The foreman scopes the task during the running workflow. The coordinator validates paths against the pinned Git tree before sending selected text to the builder. Only the coordinator can apply edits, and it checks the final patch against the validated scope. The owner reviews that patch before retaining a local branch.

Run the candidate suite on every patch. When the patch adds supported Node regression tests, run them on the base as supplemental evidence. A successful run with zero discovered tests is visibly untested and earns no suite points. Failed checks, missing required evidence and blocking findings still prevent acceptance.

## Consequences

- Starting a Codex run authorizes sending project file names and selected content without a separate path review. The isolated worker has no general checkout access. File name filters cannot identify every secret in tracked source.
- Existing deliveries retain their original limits. Reject obsolete task payloads with file restrictions. Stop legacy Codex schedules before they could acquire broader access. Newly configured schedules scope each occurrence independently.
- Frozen benchmark inputs keep their own file declarations. The reminders example still exercises regression evidence. New starter instructions work for general changes. Existing user-authored revisions change only through explicit activation.
