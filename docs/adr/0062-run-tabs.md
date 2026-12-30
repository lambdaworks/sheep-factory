# 0062 Show each run as a worktree space and remove finished worktrees

Accepted on 2026-12-28. Extends [ADR 0057](0057-herdr-spaces.md) and [ADR 0055](0055-dismiss-runs.md).

## Context

Runs execute as background Herdr Core terminals so they survive a closed panel or window and can be recovered by execution label. Owners could only see them through the panel or a viewer started by hand, so work happened out of sight. Worktrees were removed only by `delivery cleanup` or by dismissing a failed run, so accepted and discarded runs left them behind.

## Decision

Keep Core as the executor and make Desktop show it. The Spaces mod already polls each local checkout every 5 seconds. The poll now also returns the active local runs and which watched runs have released their worktree. A folder inside the store's worktrees counts as its main checkout, so a run space keeps its project.

For each active run without a viewer, create a space on the run's worktree with `focus: false` and a **Steps** tab running the step viewer from `src/panel/run-panes.ts`. Herdr's own New worktree is a space on a linked worktree, and the Spaces list nests such spaces under their main checkout. A run space therefore appears as a worktree of the project's space without another container. The run space shows no sheep or factory menu. Keep the worktree in the store rather than Herdr's worktree folder. Factory trusts only its own detached worktrees for cleanup and approval, and a branch per run would collide with the acceptance branch.

Herdr can show a space before Git finishes identifying its checkout. During that interval, match the local space's launch folder to the exact worktree in the project's active runs. Fill missing grouping information for the current render only. Herdr's Git results take precedence as they arrive.

Each viewer labels its own Core terminal `factory.viewer=<run>`, the way stage jobs carry `factory.execution`. The mod finds run spaces by that label, so no layout state or database field records them. Core does not report argv for every terminal, so argv is only a fallback. Open each run once per Desktop session, so a space the owner closes stays closed until Desktop restarts. When a watched run releases its worktree, close its space with confirmation already given, or close only the viewer panes if the owner added other panes. **Show run in Herdr** selects the run's space.

Use the worktree folder name under `herdr/` when accepting a patch. The worktree's private parent directory distinguishes repeated tasks on disk. Git branches share a namespace, so reserve the first available name in the decision transaction, adding `-2`, `-3` and so on when necessary. Check existing local branches and pending acceptances in the same project. Recovery uses the recorded name, including older names based on run IDs. Only a new owner decision may select another name after a conflict.

Remove a clean worktree automatically after acceptance retains the branch, after a discard and when a report-only run ends. Skip removal inside a transaction or while a stage job exists. Return the decision as recorded, so a replayed request gets the same response. A failed removal keeps the worktree and changes nothing else. Failed and canceled runs keep their worktree until dismissed.

## Consequences

Run spaces appear only while Desktop is open, and only for local runs. Herdr still offers **Remove worktree** on them; using it mid-run stops the run for inspection. Remote runs keep **Open worktree in Herdr**. A worktree with edits keeps its space until `delivery cleanup` succeeds. Opening a run space never changes focus. There is no setting to turn run spaces off yet.

[Product and panel](../specs/01-product.md) · [Interruptions and cleanup](../specs/05-delivery.md#flow-3-interruptions-and-cleanup) · [Operations](../operations.md#watch-a-run-in-herdr-panes)
