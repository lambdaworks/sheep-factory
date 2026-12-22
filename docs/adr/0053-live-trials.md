# 0053 Limit live comparisons by trials and tokens

Accepted on 2026-12-22 for [Phase 48](../plans/48-live-trials.md). Extends [ADR 0051](0051-evaluation-scopes.md) and [ADR 0005](0005-trust.md).

## Context

Offline comparisons run a frozen program and do not measure a model. A live comparison sends paid requests. Codex signed in with ChatGPT has no price per request, and Codex reports token counts rather than dollars. A count arrives only after a request ends.

## Decision

The owner approves a maximum number of trials and tokens for one comparison. The approval names the digest of the plan, which covers both configurations, the tasks, their order, the checks, both limits, the sign-in method, the Codex version and any prices. Changing one of them needs a new approval. Dollar estimates appear only when the owner supplies prices, and they never enforce the limit.

Check the limits before each request. Stop at either limit, or as soon as a trial has no usable token count. One request can pass the token limit because its usage is unknown until it ends. Show that before the owner approves.

Save a claim before each request and the answer straight after it. A claim without an answer may have been paid for, so report it for inspection and never send it again. An answer that was saved but not judged is judged on the next run without another request.

Keep live events in their own table. Offline comparisons, schedules, activation and quality reports do not read them as results. A live comparison offers no approval. Live and offline plans share the holdout rules, so a task seen by one cannot be presented as unseen to the other after the configurations change.

Send the model the builder's instructions, the task prompt and the files the task allows. The success criteria, checks and acceptance tests stay on the judging side.

## Consequences

Only the owner CLI can approve or start a live comparison. Workers are refused, and suites and schedules have no field for it. The first version supports two Codex builder configurations on macOS.

An interrupted request ends its comparison. The owner checks their Codex usage and approves a new one. If the operating system reuses the process ID of a dead run, the comparison stays marked as running. It is still never paid for twice.

An approval records the store it was made in, so a backup restored elsewhere cannot spend it. A backup restored to the original path loses claims made after the backup. Cancel its open live comparisons before running anything.
