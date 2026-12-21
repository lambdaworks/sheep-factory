# 0042 Save reviewed factory files in the bound checkout

Accepted for [phase 38](../plans/38-factory-files.md) on 2026-12-21. Extends [repository creation](0041-repository-factory.md) and [manual activation](0023-manual-activation.md).

## Decision

Every active revision requires a factory folder inside the checkout. Keep the path relative to the project root. Initial setup verifies an existing import or publishes the reviewed files before binding. Later imports supply comparison candidates. Draft autosave and execution snapshots stay private.

A private activation can leave the editor ahead of the files a teammate sees in Git. Manual activation, restore, approval and undo therefore verify the selected revision on disk before switching. Direct CLI decisions use the same journal and reject unrelated changes to the factory files.

Default to **Save & activate**. **Save only** leaves the generation unchanged. History can activate the saved files after a fresh comparison. A pending Improve decision requires the original evidence to remain eligible. Runs keep the revision pinned at creation.

Compare the paths and bytes of the factory files. A branch switch with identical files needs no special handling. Show the starting version, current file and private draft for conflicts. Require an explicit choice before recreating a deleted file. Rebuild the review from the current files and owner choices on confirmation. Leave the index, commits and remotes to the owner.

## Recovery

Hold the receipt writer lock. Record the expected changes in a private journal before moving originals aside and linking complete replacements into place. Resolve the resulting tree and verify its digest before recording success. The filesystem must support hard links.

After an interruption, check the receipt under the same lock. A committed receipt keeps the output. Otherwise remove only unchanged replacements identified by their temporary links, restore originals at vacant paths and preserve intervening owner edits. Keep the private draft available for a new review. Other programs may observe intermediate filesystem changes during the save. Activation always points to a complete immutable snapshot.
