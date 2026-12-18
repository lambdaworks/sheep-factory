# 26. Make run creation explicit

Follow [UI-1](../specs/01-product.md) and [ADR 0027](../adr/0027-run-actions.md).

## Acceptance checks

- [x] Show **Create run →** on the [draft](../images/26-create-run.png) in Automatic, Restricted and demo modes. Disclose the data sent to Codex and possible charges in Automatic mode.
- [x] Show **Start run** on [review](../images/26-review-run.png). Returning to edit restores the proposed files. A changed draft requires fresh review.
- [x] Preserve separate actions for reviewing and saving a paused daily schedule.

## Verification

Run `npm run verify` and `npm run test:desktop`. Inspect both screens in the private reminders window. Verify the delivery list stays empty during review and the confirmed demo completes on its own branch.

On 2026-12-16 formatting, lint, type checking, 144 offline tests and two Desktop checks passed. The isolated window used a local planner fixture, showed both steps and retained demo tree `c94014a41d2e24d6a100b1a405728d37959986fe`. The installed panel matched the tested sources.
