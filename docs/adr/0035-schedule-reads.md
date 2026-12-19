# 0035 Cache schedule rows for the open checkout

Accepted on 2026-12-18. Extends [ADR 0034](0034-work-review.md).

## Context

Opening Schedules used the project picker command. Its result includes the factory graph, checkout status, runs, other registered projects and remote cache entries. An ordinary snapshot on another page then replaced that result. Even a checkout known to have no schedules waited for a new process.

## Decision

Use `panel schedules` for the list. Import only the code needed to verify the checkout and read its binding, schedules, previews and recent occurrences. Preserve the existing `panel projects` contract.

Keep schedule rows in the open checkout's panel state. Use the count on a full snapshot to show an empty list immediately or prefetch a populated list. Share an outstanding read with navigation. On entry, render the last rows while checking for updates. Pause and enable stay disabled during validation and after a failed read. A write starts a fresh read. Switching checkouts creates new state.

## Consequences

Clicking the tab usually has no dependency on a CLI round trip. The first visit can still wait if prefetch has yet to finish. Cached data never authorizes a schedule change. The server still verifies project identity, revision and generation. A periodic full snapshot keeps the sidebar current while the page remains open.
