# 32 Align Factory with the sidebar designs

Follows [31](31-work.md). See [UI-5](../specs/01-product.md#ui-5-factory), [ADR 0036](../adr/0036-factory-review.md) and the Factory section of [design.pen](../design.pen).

| Screens | Acceptance check |
| --- | --- |
| F01, F19–F21 | Inspect Scope, select Build, edit its prompt and switch between the blueprint and Markdown. Confirm one draft and a single prompt change. |
| F02, F03, F14, F16 | Open the assigned worker from its model. Check stage usage and role. Pick a model and thinking level, check the incompatible level warning, then inspect Reviewer without changing an assignment. |
| F06, F17 | Follow a skill to its override, open the shared definition and check who inherits it. Use **Manage overrides** to return to the worker copy. |
| F04, F05 | Inspect defaults and select **Owner & scoring**. Expand the rules and check the independent scorer, rubric and score controls. |
| F07–F09 | Check the scoped YAML, worker Markdown and revert controls. Set attempts to zero. Confirm that saving succeeds, the issue is reachable from the file header and review stays disabled. |
| F10, F12, F15 | Inspect the complete changes and the reverse comparison for a restore. Simulate a changed draft token. Check that the local diff is visible and Back preserves local input. |
| F11, F13, F18 | Inspect pinned files. Confirm that a restored digest appears in two generations and the active digest has no restore action. Check the schedule warning and decision history. |
| F22–F25 | Name a stage and focus the empty prompt. Leave it empty to see the error above its helper. Type a prompt and confirm the error clears and **Add stage** becomes available without leaving the field. |
| F26–F28 | Enter zero for **Maximum attempts** in Settings and leave the field. Confirm the inline correction appears above the helper and review is disabled. |
| F29–F32 | Change `foreman` to `forema` in the inserted stage. Inspect the full row and correction, scroll past it and follow the header arrow. Correct the name and check the scrollbar, indentation and review controls. |
| F33 | Reopen the invalid draft and open the Workflow picker. Check for **Blueprint** and **Build prompt** only. Verify that **Edit full factory source** still exposes all files and that returning restores Workflow. |

## Verification

Run `node --test test/integration/workflow.test.ts` for the editor interactions and `npm run verify` for the offline suite. Run `npm run test:desktop` in a graphical macOS session. The private Desktop test imports the reminders example, opens the editor and renders synthetic Factory states. It checks for 33 distinct PNGs and zero deliveries. Compare `artifacts/screenshots/factory-*/F01.png` through `F21.png` against the Factory screens and `F22.png` through `F28.png` against **02A Controls**. Compare F29–F32 with **02N Source editor errors** and N03b–N03d. The separate Desktop walkthrough exercises actual saves, validation, activation, restore and local delivery.

Use the native editor's numbering within each section. The blueprint begins at line 1 in Workflow. Full factory source keeps the original file numbers. The segmented scrollbar and the header link locate offscreen errors. Check the tooltip by hovering over the inline alert and by tabbing to it. Verify two problems on the same line share one mark and remain reachable with the header controls. See [ADR 0037](../adr/0037-source-diagnostics.md). Native Markdown inputs show the literal source. Keep manual model entry and Codex defaults accessible alongside the catalog.

On 2026-12-18, Node 26.8.1 passed all 186 offline tests and four private Desktop checks. The walkthrough retained the second patch with tree `c94014a41d2e24d6a100b1a405728d37959986fe`. Manual comparison of all 21 native captures with Pencil at 820 × 700 led to adjustments to the stage diagram, model picker, scoring fields, error indicator and draft footer. The screenshot test checks distinct frames. Visual comparison remains manual.

On 2026-12-19, all 195 offline tests and five private Desktop checks passed through Herdr Core. Compared F08 and F29–F32 with Pencil at 820 × 700. The worker error and corrected row kept the same position after a wrapped prompt. The offscreen capture retained the red segment and showed the upward header arrow. The interaction tests drive hover, focus, wheel and drag handlers with simulated events. The native captures set the corresponding view states directly.
