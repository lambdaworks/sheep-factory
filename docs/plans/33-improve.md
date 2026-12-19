# 33 Align Improve with the sidebar designs

Follows [32 Factory](32-factory.md). See [UI-4](../specs/01-product.md#ui-4-improve), [ADR 0017](../adr/0017-change-review.md) and page 07 of [design.pen](../design.pen).

| Screen | Acceptance check |
| --- | --- |
| I01 · Suggestions | Show eligible decisions first. Separate investigations, experiments and production monitoring from synthetic replays. |
| I02 · Quality | Switch between Production and Demo. Check reviewed outcomes and verify that false positives display a count. Use All metrics and deliveries for trends, coverage gaps, cost and contributing cases. |
| I03 · False positives | Inspect a recommended patch that needed rework. Open the original evidence even when a later attempt was accepted. Return to the same metric, cohort and filters. |
| I04 · Shadow threshold | Inspect the proposed change, supporting defects, counterexamples and gaps before drafting. Preserve the choice of exploratory or example protocol. Hide actions if the pattern changes. |
| I05 · Held-out comparison | Check the pair shortfall, changed decisions and regressions. Recompare when more evidence arrives. Earlier replays stay read-only. |
| I06 · Experiments | Distinguish eligible, blocked and running offline trials. Inspect results or cancel a running benchmark. Keep threshold replay history accessible. |
| I07 · Eligible change | Inspect the edit, paired outcomes, check regressions, budget and rollback target. Only the current eligible comparison offers approval. |
| I08 · Activation follow-up | Distinguish pending evidence from a measured outcome. Show the generation and revisions, link to History and offer Undo only for the matching current activation. |
| I09 · Rejection | Keep the diff visible with the multiline reason. Cancel returns to the review. A blank or oversized reason cannot be submitted. |

## Verification

Run `npm run verify` for the offline checks and `npm run test:desktop` in a graphical macOS session. The latter writes I01–I09 to `artifacts/screenshots/improve-*`. The screenshots use synthetic examples in an isolated Desktop home. The test checks for distinct images and zero deliveries. Compare them visually with the 820 × 700 designs. The separate Desktop walkthrough uses an actual local demo delivery and a pinned offline benchmark.

On 2026-12-19, Node 26.8.1 passed all 196 offline tests and six Desktop checks. The demo retained tree `c94014a41d2e24d6a100b1a405728d37959986fe`. Manual comparison covered all nine screens at the reference size. Examples include [Suggestions](../images/33-suggestions.png), [Quality](../images/33-quality.png) and [change review](../images/33-change.png). The panel uses the active Desktop theme and keeps additional evidence accessible below the summaries.

After the navigation change, `node --test test/live/panel-desktop.ts` passed with assertions that the accepted second attempt still opens the first reviewed patch from False positives, Back restores the selected metric, and approval keeps the matching activation and undo request together.
