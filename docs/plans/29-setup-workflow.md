# 29 Align setup and workflow editing

[Design](../design.pen) · [Product](../specs/01-product.md#ui-1-project-and-intake) · [Decision](../adr/0032-setup-workflow.md)

1. Compare A01 and C01 with a fresh checkout. Confirm the centered form opens directly and advanced settings expand in place. Exercise import, demo and the model picker.
2. Use L04a–L04j to check insertion, YAML inspection, Undo, worker creation, inheritance and skill overrides. Back to basics must preserve the workflow. Test the Rework inspector from A02a.
3. Use A03 to review a pristine starter and an edited one. Neither review changes the binding. Use this factory enables delivery. Check A04 when there are no prior runs.
4. Compare F19–F21 with an active factory. Select Build, edit the prompt and switch between Visual and YAML. Inspect the saved revision in History and verify its files remain read-only.

At 820 × 700, check the 36 px content inset, 403 px inspector origin, 21 px inspector headings and the right-aligned Visual/YAML switch. Check narrow panels for accessible controls. In F20-errors, scroll to the last line with two invalid settings. Keep both marks, the mode switch, problem message and footer visible. Check that the marks, error count and message jump to the relevant line. In F20-stage-errors, verify that the incomplete `consider:` stage has one mark, a red source excerpt and two navigable problems. Fixing the draft clears the marks.

Run `node --test test/integration/workflow.test.ts test/integration/panel.test.ts` for panel behavior and `npm run test:screenshots` in a graphical macOS session for native captures. Inspect native text clipping, hit targets and popover positioning separately from layout estimates.
