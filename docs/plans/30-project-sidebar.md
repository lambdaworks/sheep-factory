# 30 Align the project panel with shared components

Follows [29](29-setup-workflow.md). See [UI-2 and UI-5](../specs/01-product.md#ui-2-views), [CFG-5](../specs/04-factory.md) and [ADR 0033](../adr/0033-project-sidebar.md).

1. Compare the native panel with 02A–02J and the sidebar examples in [design.pen](../design.pen). Check the project switcher, navigation, review actions, status text and shortcuts. Collapse the sidebar and check the narrow drawer.
2. Open Workflow, Workers, Skills and Settings on the same draft. Change settings and a prompt, switch views, revert one section and inspect the combined diff. Check diagnostics on both sides of the source boundary.
3. Filter workers to one match and no matches. Create an unassigned worker, verify that Build keeps its assignment, then replace its worker and confirm removal. Verify that cancellation preserves assignments, the foreman is protected and shared skills survive.
4. Run `npm run verify` and `npm run test:desktop`. Inspect the native selector, its empty state and the actions menu, plus the local delivery review and retained branch.

## Verification on 2026-12-18

With Node 26.8.1, `npm run verify` passed 183 offline tests. The focused workflow test also exercised the collapsed sidebar and narrow drawer. Both private `npm run test:desktop` checks passed, including acceptance of the demo patch at `c94014a41d2e`. Native captures covered setup, Settings source, Workflow, Next stage, worker search and actions, model selection, skills, Inbox, patch review and History. The comparison used visual inspection of the captures. There is no pixel-difference threshold.

The shell pass added native captures of the collapsed rail, Inbox and open drawer in a 388 px container, full-source file switching, worker reassignment and deletion confirmation. The full-source check verifies that the edited settings and workflow appear together. Both Desktop checks passed again.
