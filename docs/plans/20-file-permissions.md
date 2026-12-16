# Iteration 20. Review file permissions

[Documentation](../README.md) · Requires [19 Follow the active project](19-context.md) · [ADR 0021](../adr/0021-file-permissions.md)

## Scope

[New run](../specs/01-product.md#ui-1-project-and-intake) · [Panel commands](../specs/03-storage.md) · [Delivery lifecycle](../specs/05-delivery.md#flow-1-candidate-lifecycle)

Let an owner describe the task and acceptance case before choosing exact paths. Keep manual selection and the fixed reminders demo available.

## Implementation order

1. Separate task description validation from permission checks. Share checkout, revision, capacity and schedule validation with review.
2. Rank committed paths locally. Request a structured list and reason from an isolated Codex process through Core.
3. Reject invalid answers. Recheck the draft after inference and present the exact list for approval.
4. Move the picker to Advanced settings. Carry a proposal into Restricted mode on edit.
5. Exercise both credential methods with offline fixtures, then verify the native panel and real Core transport.

## Acceptance checks

- [x] [New run](../images/20-automatic.png) requires only task and acceptance text for a one-time Codex draft with default settings. It discloses the data sent and possible cost.
- [x] A stale commit, stale generation or invalid schedule prevents an unnecessary request. An answer for a changed checkout cannot start work.
- [x] Existing files must be on the shortlist. Reject path traversal, wildcards, untracked collisions, duplicate paths, existing regression tests and proposals missing a new regression test.
- [x] [Proposal review](../images/20-proposal.png) shows new paths and a reason. No delivery, worktree, schedule or receipt is created by a suggestion.
- [x] Editing a proposal preserves paths. Manual review uses local validation. Only explicit confirmation submits the reviewed files.
- [x] A daily proposal includes three upcoming times. A saved schedule starts paused and uses fixed permissions.

## Verification

Run these checks separately on macOS.

```sh
npm run check
npm test
npm run test:live
npm run test:desktop
```

The Desktop fixture drives an isolated Herdr window, requests suggestions through Core with a stand-in Codex executable and checks that no delivery exists during review. It then switches to the reminders demo to exercise delivery, rework and acceptance.

On 2026-12-16, formatting, lint and type checks passed. The final runs passed 126 offline tests, five live Core tests and two Desktop tests. The Desktop walkthrough retained tree `c94014a41d2e24d6a100b1a405728d37959986fe`. The installed panel matched the tested source. Both credential paths used offline planner fixtures. No paid model call was made. Earlier Git and Core timeouts cleared on separate reruns.
