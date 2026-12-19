# 0034 Keep feedback and evidence on the same attempt

Accepted on 2026-12-18. Updates the placement of evidence and the diff switch in [ADR 0016](0016-run-review.md). Extends [ADR 0033](0033-project-sidebar.md).

## Context

The sidebar leaves less horizontal space for a patch. A form in the fixed footer further reduces the height available for evidence. Owners need to refer to the same patch and checks while writing a reason.

## Decision

Use the Work layouts W01–W18 in [design.pen](../design.pen). Put the attempt in the toolbar, then show evidence tabs, outcomes and the selected evidence. Keep the file summary and expanded diff together. Put **Full diff** below the grouped files and **Show by file** above the raw diff. The owner can collapse a long file from its header.

Use the page body for feedback and keep only the actions in the footer. Looking at evidence while composing a reason replaces submission with **Return to feedback**. Preserve the draft only while the same review is open. Keep the existing evidence identity checks and server-side gate.

Retain independent owner judgment. The W06 recommendation is available in **Decisions** after the owner responds, when the quality report releases it. A failed check links to the recorded output.

## Consequences

A review has one scroll area. Opening a feedback form or returning to the evidence resets the page position. Owners can still inspect prior attempts separately. The renderer needs no additional score access or delivery commands.
