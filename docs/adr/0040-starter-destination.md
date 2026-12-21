# 0040 Create reviewed starters in the checkout

Accepted for the creation part of [phase 37](../plans/37-factory-root.md). Amends [ADR 0011](0011-setup.md) and [ADR 0032](0032-setup-workflow.md).

## Context

A private starter lets the owner edit safely before binding. Teams also need the definitions in a folder they can inspect and commit. Importing a folder must preserve its contents.

## Decision

Default new Desktop starters to `.factory/` under the verified checkout. Allow an existing empty directory inside the same checkout. Selecting an empty folder through Import offers the same creation path. Keep drafts and runtime state private.

Review lists the destination and every resolved file. Include the target path and directory identity in the comparison. Only **Create and use factory** writes the reviewed bytes. Check the checkout, target and candidate again, create each file exclusively, resolve the result and bind it only if its digest matches. Record the project folder as the import source. Leave staging and commits to the owner.

## Consequences

Older private starters and existing imports keep their original activation behavior. Later edits still use private revisions pending [phase 38](../plans/38-factory-files.md). A failed receipt rolls back the database and attempts to remove unchanged files created by that operation. A process interruption can leave files on disk. Setup refuses to overwrite them. Automatic recovery, discovery and migration remain open in phase 37.
