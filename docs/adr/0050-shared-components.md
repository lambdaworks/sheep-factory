# 0050 Pin shared components from owner-selected Git repositories

**Accepted · 2026-12-22** · [Phase 45](../plans/45-components.md) · [Factory profile](../specs/04-factory.md#shared-components)

## Context

An import may name a moving branch. A factory in a checkout does not have permission to contact a forge, select credentials, or read arbitrary paths on the owner's machine. A saved revision must remain usable when a source changes or becomes unavailable.

## Decision

The owner maps each declared repository identity to a trusted local Git checkout or bare mirror for one preview and import. This mapping is the owner's assertion about provenance. Sheep Factory does not verify the repository's remote or signers. Git reads committed objects with replacement refs, lazy fetching and transport disabled. The resolver never checks out files or runs setup commands.

Record the alias, declaration digest, repository identity, ref, directory, full commit and file hashes. Keep the selected source and the resulting definitions in the private object store. The unexpanded documents remain the only repository write targets. Replay unchanged declarations against the pinned objects, including during review, activation, recovery and editing.

Checking for updates requires fresh access. Review source changes, effective changes and commit identity, including a commit-only update. Reject a preview if the selected revision moves before import. After import, activation rebuilds the candidate from stored objects and checks the exact comparison and generation. Existing deliveries keep their revisions. Schedule and event grants remain separate.

## Consequences

The owner maintains the local mirror. Uncommitted source edits are invisible. An unavailable source blocks fresh resolution. Missing stored evidence blocks reuse. Hosted Warp components and adapters outside the local execution profile remain unavailable.
