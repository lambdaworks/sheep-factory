# 31 Align Work with the sidebar designs

Follows [30](30-project-sidebar.md). See [UI-2](../specs/01-product.md#ui-2-views), [UI-3](../specs/01-product.md#ui-3-decisions-and-reconnect) and [ADR 0034](../adr/0034-work-review.md).

| Screens in [design.pen](../design.pen) | Check |
| --- | --- |
| W01, W10, W16 | Compare an empty Inbox, pending reviews, live progress and recent runs. Open Runs and return to the originating row. |
| W02, W03, W17 | Enter a task and acceptance case, expand limits and launch details, and check that missing Codex blocks one-off model runs while preserving input. |
| W04, W11, W12 | Inspect numbered stages, a disconnected worker and newest-first events. Open a terminal only when its identity matches. |
| W05–W09, W18 | Review a patch, open failing checks, revisit evidence from the feedback form and cancel discard. Request rework in the demo, accept the next attempt and inspect the retained branch. |
| W13–W15 | Choose **Schedules → New schedule**. Check the three UTC times, save paused and inspect the pinned generation before enabling. |

## Verification

Run `npm run verify` and `npm run test:desktop`. The latter saves synthetic Work screens to a new `artifacts/screenshots/work-*` directory. It checks for distinct PNGs and no deliveries. Compare the frames visually with W01–W18. The separate native demo exercises the controller, real local delivery, file count, rework and retained branch. It makes no paid requests.

On 2026-12-18, Node 26.8.1 passed all 184 offline tests and all three private Desktop checks. Visual inspection of the 18 frames caught a running indicator on a pending patch. The corrected Inbox showed the recorded file count. The demo accepted the second attempt and opened the retained branch for tree `c94014a41d2e`. The visual comparison was manual.

### Schedule navigation follow-up

Verify a known empty list, background prefetch, cached rows during a delayed response, reconnect and switching projects. The private Desktop run saves a paused schedule, visits Inbox and checks that the row is present during the next refresh. The standalone schedule read returns the most recent five occurrences and keeps older events available in the CLI.

Nine alternating local calls per command on a checkout with no schedules gave median times of 167 ms for `panel projects` and 85 ms for `panel schedules`. These timings include Node startup. The test for immediate rendering checks that the cached row is present before the request resolves.
