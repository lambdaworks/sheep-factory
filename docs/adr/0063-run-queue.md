# 0063 Queue runs and limit only working runs

Accepted on 2026-12-28. Replaces the one-writer rule in [spec 05](../specs/05-delivery.md) and the open-delivery capacity in [spec 09](../specs/09-expansion.md).

## Context

A project allowed one unfinished run, enforced by the `delivery_writer` index, and a machine allowed two. A run waiting for owner review or an answer held its slot, so an unreviewed patch blocked new work. Starting a run without a free slot failed with "Another run is in progress". Each run already has its own detached worktree and its own acceptance branch, so runs of one project no longer write to the same files.

## Decision

Accept every valid start. When no slot is free, record the run in the new `queued` state. Its task, factory revision, check plan and base commit are bound at that moment, as for a started run. The worktree folder is reserved and the Git worktree is created only when the run leaves the queue.

Count only working runs: `running`, `canceling` and `accepting`. Runs waiting for the owner (`await_owner`, `await_gate`, `inspection`, `exhausted`) and queued runs take no slot. A run starts when both limits have room:

- Per project on this machine: `project_settings.parallel`, default 2.
- Per machine across projects: `machine_limits.capacity`, default 4.

Both accept 1–32 or Unlimited, stored as 0. Both are private to the machine and never written to `factory.yaml`. The owner sets them in the Machines dialog or with `projects parallel` and `projects limit`.

Queued runs start in order of creation. `admit` takes the oldest queued run in one transaction that rechecks both limits, creates its worktree and moves it to `running` with an `admitted` event, then wakes its coordinator. If the worktree can't be created the run fails with a reason. Admission runs when a coordinator finishes driving a run, when the panel refreshes, after a limit changes and on each schedule tick. A coordinator that frees a slot also starts an admission process for every other project on the machine with queued runs.

Cancelling a queued run moves it straight to `canceled` and removes its reserved folder. Rework and gate answers resume an existing run immediately, even when the limits are reached, because the owner acted on a run that had already started. Schedules and events submit their runs and let them queue. Each automation still keeps at most one pending occurrence. Benchmarks keep waiting for a free slot because they run inside the tick.

## Consequences

The unique `delivery_writer` index is dropped. A project can have many unfinished runs. Two runs from the same base can change the same file. Each produces its own branch, and the conflict shows when the branches are merged. A queued run keeps its base commit even if the checkout moves on. Remote placement still treats a runner with an unfinished run as busy.
