# 27. Start from the task

See [ADR 0028](../adr/0028-task-intake.md), [New run](../specs/01-product.md#ui-1-project-and-intake), [delivery](../specs/05-delivery.md) and [quality](../specs/06-quality.md).

## Acceptance checks

- [x] Show [Start run](../images/27-start-run.png) on the draft and send one start request. Keep the [schedule preview](../images/27-schedule.png) local.
- [x] Remove the file picker, suggestion command, planner process and required paths from delivery inputs. Reject unsafe or untracked selections by the foreman.
- [x] Deliver a documentation-only change in isolated checkouts with and without existing tests. Preserve the original checkout and record the accepted tree.
- [x] Preserve the optional base comparison in the retry demo. Verify failing checks and blocking findings still stop acceptance.
- [x] Reject obsolete schedule permissions before dispatch. Prevent new schedules from storing an editable file list.

## Verification

On 2026-12-16 `npm run verify` passed formatting, lint, type checking and 143 offline tests. Both `npm run test:desktop` checks passed and the demo retained tree `c94014a41d2e24d6a100b1a405728d37959986fe`. The first `npm run test:live` attempt saw the cancellation fixture finish before cancellation. All five checks passed on rerun. Documentation-only runs used a local stand-in for Codex.
