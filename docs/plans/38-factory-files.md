# 38 Save reviewed files and detect repository changes

**Implemented** · [Alignment review](../open-factory-alignment.md) · Follows [37 Discover and create a factory in the repository](37-factory-root.md)

Round-trip edits between Desktop and Git while keeping active runs pinned.

[Private drafts](../adr/0022-factory-editor.md) · [Activation](../adr/0023-manual-activation.md) · [Revision contract](../specs/08-revisions.md)

## Decision

Default to **Save & activate** and offer **Save only**. Show the changes on disk and the revision future deliveries will use. See [ADR 0042](../adr/0042-repository-saves.md).

## Scope

Track the disk version that a draft started from. Compare the draft, working tree and active snapshot in Desktop and CLI status. Recheck file identity and content before writing. Preserve comments, formatting and unknown extensions outside the edited fields.

Use the same comparison for changes made by Git, an editor or another tool. A branch switch alone leaves the review valid when the factory files are unchanged. If a file changed or disappeared, pause the save and show the original, the current disk state and the private draft. Mark missing files as **Deleted on disk**. Require explicit review before recreating a file. Leave Git operations to the user.

Use the same review path for manual edits, approved improvements and restores. Define recovery for interruption between file writes and private bookkeeping. Leave unrelated files, Git index and remotes alone.

## Acceptance checks

- [x] Edit YAML and a Markdown prompt in one draft. Autosave stays private. Save writes the reviewed files. A fresh import sees the same content and untouched files remain byte-identical.
- [x] Detect external edits and deletions without reimport. A stale review cannot overwrite newer content or recreate a deleted file. Keep the private draft available during comparison and reload.
- [x] Switch branches with identical factory files and save without a warning. Repeat with a changed or deleted factory file and verify the same conflict flow as an external edit.
- [x] Exercise additions, removals, failed writes and retry. Recovery identifies any partial save and never activates mixed bytes.
- [x] Review a restore and an Improve change against newer disk content. Verify queued work keeps its snapshot and a newly activated generation invalidates stale approvals.

## Verification

[Repository tests](../../test/integration/repository.test.ts) cover changes across checkouts, private drafts, file comparisons, rollback and a killed writer. [Improve tests](../../test/integration/improve-project.test.ts) verify approval evidence. The [Desktop walkthrough](../../test/live/panel-desktop.ts) exercises saving, later activation, restore and improvement in a private home.

Next proposed phase · [39 Author and validate automation files](39-automations.md)
