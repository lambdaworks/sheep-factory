# ADR 0054. Activate committed factory changes

Accepted on 2026-12-22. Extends [ADR 0009](0009-activation.md), [ADR 0023](0023-manual-activation.md) and [ADR 0042](0042-repository-saves.md).

## Context

Owners edit factory files in their editor and commit them. The active revision stayed on the snapshot taken at setup until the owner chose **Save & activate**. Runs then used instructions the owner had already replaced, with no sign of it outside the Workflow editor. A run's code comes from its base commit, but its factory did not.

## Decision

Follow the factory folder in `HEAD`. Before a run starts, and on each panel refresh and schedule tick, read the folder's tree from the current commit. When that tree differs from the last one handled, resolve it from a `git archive` of the commit, never from the working tree. When its revision differs from the active one, register and activate it as a new generation. Record a `commit` activation with the commit ID. Mark it as the saved revision, so the editor compares uncommitted edits against it.

Keep schedules and event grants across a commit activation when their automation, target and task are unchanged. Only the pinned revision and generation move. Other schedules stop as before.

Some changes widen what workers may do: write permissions and hooks, checks, shared components, automations, webhooks, the repository, and worker roles or harnesses. Register those commits without activating them, and block new runs until the owner reviews the revision under **Factory → History**. Activating it, or another commit that removes the change, unblocks runs. Prompts, stages, routes, gates, skills, scorers, models, attempts and thresholds activate automatically.

A local **Save & activate** stays in effect until the next commit that changes the factory folder. The first time a store sees a commit, it keeps an active revision that matches the files on disk, so an existing local activation survives the upgrade.

Uncommitted factory edits stay out of runs by default. **Try my uncommitted factory** runs once with the files on disk. That draft revision is registered but not activated, the run carries `draftFactory`, and Quality, Improve and follow-up observation leave it out. A draft with a permission change is refused. Remote runners and schedules never use a draft.

Check the base commit before any stage starts. A symbolic link or submodule anywhere in the tree stops the run with the paths named, because the checks copy regular files only.

A linked Git worktree opens the project of its main checkout when that checkout has an active factory and the worktree has none. A run's private worktree always opens its project. Opening either one never registers a new project. The panel names the worktree it was opened from.

## Alternatives considered

Reading the working tree would let unreviewed, half-written edits steer runs. Activating every commit without a guardrail would let a pulled commit grant new write paths or triggers silently. Removing **Save & activate** would break Improve approvals, restores and undo, which write files before they are committed.

## Consequences

Factory history now includes commit activations. Switching branches can change the active factory. A commit that changes permissions blocks runs on every machine that follows it until reviewed there. A draft run's evidence cannot support an Improve proposal.

## Affected specifications

[Activation and rollback](../specs/08-revisions.md#rev-6-committed-factory) · [Data and command contracts](../specs/03-storage.md)
