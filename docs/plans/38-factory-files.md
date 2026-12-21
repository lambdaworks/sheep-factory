# 38 Save reviewed files and detect repository changes

**Proposed · Awaiting review** · [Alignment review](../open-factory-alignment.md) · Follows [37 Discover and create a factory in the repository](37-factory-root.md)

Round-trip edits between Desktop and Git while keeping active runs pinned.

[Private drafts](../adr/0022-factory-editor.md) · [Activation](../adr/0023-manual-activation.md) · [Revision contract](../specs/08-revisions.md)

## Decision for review

Should a reviewed save and activation be separate actions? Show exactly which files will change and which revision future deliveries will use.

## Scope

Track the disk version that a draft started from. Compare the draft, working tree and active snapshot in Desktop and CLI status. Recheck file identity and content before writing. Preserve comments, formatting and unknown extensions outside the edited fields.

Use the same review path for manual edits, approved improvements and restores. Define recovery for interruption between file writes and private bookkeeping. Leave unrelated files, Git index and remotes alone.

## Acceptance checks

- [ ] Edit YAML and a Markdown prompt in one draft. Autosave stays private. Save writes the reviewed files. A fresh import sees the same content and untouched files remain byte-identical.
- [ ] Detect external edits, deletions and branch switches without reimport. A stale review cannot overwrite a newer file. Allow reload or comparison without dropping the draft.
- [ ] Exercise additions, removals, failed writes and retry. Recovery identifies any partial save and never activates mixed bytes.
- [ ] Review a restore and an Improve change against newer disk content. Verify queued work keeps its snapshot and a newly activated generation invalidates stale approvals.

## Verification

Extend [editor](../../test/integration/editor.test.ts), [workflow](../../test/integration/workflow.test.ts) and [improvement](../../test/integration/improve-project.test.ts) tests. Compare working-tree and staged diffs in a fixture with unrelated pending edits. Exercise the save and conflict flow in a private Desktop home.

Next proposed phase · [39 Author and validate automation files](39-automations.md)
