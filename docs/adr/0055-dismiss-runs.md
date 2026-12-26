# ADR 0055. Dismiss ended runs instead of deleting them

Accepted on 2026-12-22.

## Context

A failed or canceled run offered no action. Owners could not tell what to do with it, and its worktree stayed on disk. Run events are append-only evidence for Quality and Improve, so a run cannot be deleted.

## Decision

Give failed and canceled runs a **What happened** view with the reason, stage, time, worktree and factory revision, and two actions. **Run again** opens New run with the task, acceptance criteria, task type and time per stage copied, and names the run it came from. **Dismiss** asks for confirmation, then records a `dismissed` event that sets `dismissed` on the run without changing its state. It removes the worktree when it is clean and keeps it when it has changes, and says where it is. Runs lists dismissed runs in a collapsed group with **Run again** and **Open**. Work leaves them out of recent runs.

## Consequences

Quality, Improve and history read dismissed runs as before. A dismissed run cannot be dismissed again or revived. The designs are W22 to W25 in `docs/design.pen`.

Since 2026-12-26 a discarded run also offers **Run again**, in Runs and on the run itself. It starts from the latest commit, while **Request rework** keeps the original one.
