# 0058 Preload pages and read only their data

Accepted on 2026-12-23. Extends [ADR 0035](0035-schedule-reads.md).

## Context

Every page change started the CLI and rebuilt the whole project snapshot. An active factory ran six Git commands per read. Improve, Quality, History and run details showed a loading note on their first visit. Factory waited for a snapshot and then for a second command that opened the draft.

## Decision

Add `panel pages`. It returns the project binding and only the requested Improve, History, Quality, run or draft data. Merge the result into the shared snapshot when project, root, generation and active revision all match. Otherwise read the full snapshot. Polling, manual refresh and every read after a write stay full.

After a snapshot, preload the missing pages, up to five runs from the Inbox and the Factory draft with one `pages` call. Discard the result if a write started meanwhile or the binding changed. Attempt each item once per binding. A failed preload leaves the page to load normally.

Open Factory from the draft in memory, then refresh in the background. If that refresh finds another active revision and the draft has no edits, reopen it from the new revision. Edited drafts keep the existing conflict handling.

Take the commit from `git status` and reuse it when following committed changes. Store the factory tree and the demo check in `commit-cache/`, one file per project, valid for one commit. Failed commands are never stored. Checks that authorize a run still ask Git.

## Consequences

A preloaded page draws without waiting for the CLI. The first load, and a page opened before its preload finishes, still wait. Shared data such as the run list can be one polling interval old while a page is refreshed alone. Cached data never authorizes a write. The server checks identity, revision, generation and version again.

The commit cache can be deleted at any time. Backups leave it out.
