# ADR 0016. Keep owner actions tied to the visible attempt

Accepted on 2026-12-16. Extends [ADR 0006](0006-gates.md) and [ADR 0014](0014-work.md).

## Context

A long patch could push the decision buttons several screens below the task. The same view also showed earlier decisions, so a reviewer could lose track of which attempt the buttons would affect.

## Decision

Put the current run's actions in a fixed footer outside the evidence scroll area. Show the task, acceptance case, check outcomes and any blocking findings before the evidence tabs. Open the first file in a text patch and keep the complete diff available. Fall back to the original diff when the file boundaries or format are ambiguous.

Classify additions and removals inside hunks so file headers never count as changes. Keep colors on in both patch views. Group consecutive lines of the same color into short blocks to reduce the number of elements. Place the file and full diff switch above the patch so a long file cannot push it out of reach.

Use one renderer for current and prior attempts, factory edits and restores, threshold proposals and builder comparisons. Keep each factory file label next to its patch. Compare complete builder texts line by line for display while retaining both versions. Keep logs and review notes outside the diff so their contents cannot be mistaken for edits.

Let the page handle scrolling for patches and check logs. Render logs and unrecognized patches as selectable, escaped text that expands to its content. This keeps the scroll target consistent when the pointer moves over a long log.

Show the failed check or blocking finding in the footer and link to the recorded checks. Keep the server's acceptance decision authoritative.

Keep feedback in memory for the displayed attempt. Compare the run, attempt, version, gate, candidate and evidence before dispatching a decision. Reset the form on a changed review. When the owner inspects prior decisions, replace current decision actions with a return to the current patch. The existing delivery engine rechecks every decision.

## Consequences

The owner can inspect the patch and logs while composing feedback. An ordinary refresh preserves the draft for the same review. A stale review requires a fresh decision. Parsing a diff affects presentation only. The original diff, evidence digests and owner request format remain unchanged.

[Product and panel](../specs/01-product.md#ui-3-decisions-and-reconnect) · [Iteration 15](../plans/15-review.md)
