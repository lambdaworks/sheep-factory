# 37 Discover and create a factory in the repository

**In progress · D01–D03 implemented** · [Alignment review](../open-factory-alignment.md) · Follows [36 Pin the specification and separate validation from execution](36-compatibility.md)

Open a fresh clone and migrate an existing private factory without losing history.

[Setup](../adr/0011-setup.md) · [Storage](../specs/03-storage.md) · [Factory configuration](../specs/04-factory.md)

## Decision for review

[ADR 0040](../adr/0040-starter-destination.md) selects `.factory/` by default. An empty directory in the checkout is also supported. Still to review are discovery, ambiguous roots, migration and recovery after interruption.

## Scope

Use the verified checkout for project files and private storage for runtime state. Show the root, files and collisions before creating anything. Treat external imports as read-only sources unless the owner selects a managed destination.

Offer an explicit migration from the active snapshot, including panel edits absent from the original import. Preserve relative paths, shared and worker-local skills, prompts and referenced resources. Exclude drafts, task history, credentials and machine grants.

## Acceptance checks

- [x] A clean project can create the starter under the chosen root. Cancel leaves the checkout, index and binding unchanged.
- [ ] A fresh clone discovers a committed factory without writing a second starter, activating it or enabling triggers.
- [ ] Migrate a project whose active revision differs from its last import. Resolve the exported files and compare paths and content hashes with the selected snapshot.
- [ ] Repeat migration without duplication. Refuse conflicting files, path escapes and symlinks. After interruption, recover without losing the original private revision or an unfinished draft.

## Verification

The [destination tests](../../test/integration/destination.test.ts) cover private previews, edited and pristine starters, receipt retry and rollback, folder replacement, collisions, symlinks and unchanged Git state. The [native journey](../../test/live/panel-screenshots.ts) exercises importing an empty folder through confirmation.

Use temporary Git checkouts and separate state directories in [setup](../../test/integration/setup-panel.test.ts), [factory](../../test/integration/factory.test.ts) and [store](../../test/integration/store.test.ts) tests. Inspect Git status, including untracked files, before and after migration.

Next proposed phase · [38 Save reviewed files and detect repository changes](38-factory-files.md)
