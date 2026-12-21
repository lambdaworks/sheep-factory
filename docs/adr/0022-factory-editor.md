# ADR 0022. Keep a private, editable draft for each checkout

Accepted on 2026-12-16. Extends [ADR 0018](0018-blueprint.md).

## Context

Changing a prompt can involve both the workflow YAML and a referenced Markdown file. The import folder may have moved, or the active factory may include an approved improvement that never existed in that folder.

## Decision

Start a draft from the immutable snapshot displayed for the active factory, or from the selected import before initial binding. Edit the pinned YAML and Markdown files with native editors. Leave other resources intact. Use **Save draft** to store changed file contents, the source digest and a new concurrency token in the private project database. Allow an unfinished draft to contain invalid syntax. Discard requires confirmation.

Resolve a private temporary copy of the complete snapshot for **Validate** and **Review changes**. Only existing source paths are editable. Use the pinned Open Factory validator and local adapter rules. Show the first diagnostic with a link to the relevant line. Preserve each editor's changes while navigating within the panel.

[ADR 0039](0039-factory-compatibility.md) extends private editing to source-only imports.

## Consequences

A saved draft survives reopening. Another panel must reload after a conflicting save. The original import directory stays untouched. New resources still require a directory import. Configuration checks run locally without a provider call, so model availability remains unknown. Saved text is part of local database backups. Keep credentials out of prompts.

[Iteration 21](../plans/21-factory-editor.md) · [Editor contract](../specs/04-factory.md#cfg-4-editing-a-snapshot)

[ADR 0024](0024-visual-editor.md) extends the existing-path rule to allow adding and removing standalone skills.
