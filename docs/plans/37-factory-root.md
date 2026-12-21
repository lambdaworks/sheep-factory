# 37 Discover and create a factory in the repository

**Implemented** · [Alignment review](../open-factory-alignment.md) · Follows [36 Pin the specification and separate validation from execution](36-compatibility.md)

Discover definitions in a fresh clone and create new factories in a reviewed folder.

[Setup](../adr/0011-setup.md) · [Storage](../specs/03-storage.md) · [Factory configuration](../specs/04-factory.md)

## Decision

[ADR 0040](../adr/0040-starter-destination.md) selects `.factory/` by default. An empty directory in the checkout is also supported. [ADR 0041](../adr/0041-repository-factory.md) covers discovery, explicit selection and interruption recovery.

## Scope

Use the verified checkout for project files and private storage for runtime state. Show the root, files and collisions before creating anything. Treat external imports as read-only sources.

## Acceptance checks

- [x] A clean project can create the starter under the chosen root. Cancel leaves the checkout, index and binding unchanged.
- [x] A fresh clone discovers a committed factory without writing a second starter, activating it or enabling triggers.
- [x] Refuse conflicting files, path escapes and symlinks. Preserve owner edits and drafts after interruption.

## Verification

The [destination tests](../../test/integration/destination.test.ts) cover private previews, edited and pristine starters, receipt retry and rollback, folder replacement, collisions, symlinks and unchanged Git state. The [native journey](../../test/live/panel-screenshots.ts) exercises importing an empty folder through confirmation.

The destination suite also exercises a fresh clone, multiple roots and child processes interrupted before and after receipt commit.

## Owner validation

1. In a new project, review the starter and cancel. Verify that Git status is unchanged.
2. Review again and choose **Create and use factory**. Check that the reviewed files appear in the selected folder and remain unstaged.
3. Open a fresh clone containing the committed definition. Select **Review**. Verify the project remains unbound until you explicitly activate it.

Next proposed phase · [38 Save reviewed files and detect repository changes](38-factory-files.md)
