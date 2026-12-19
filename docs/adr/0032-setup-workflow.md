# 0032 Use one workflow draft during setup and later edits

Accepted on 2026-12-18. Extends [ADR 0026](0026-inline-factory-editing.md) and [ADR 0031](0031-workflow-stages.md).

## Context

The first setup used the same navigation and actions as an active factory. Inspecting generated YAML opened the activation review. It was easy to lose track of which changes were saved and which ones would affect deliveries.

## Decision

Use a three-step flow until the checkout has an active revision. Start on Basics, create a local starter on Edit workflow, and reuse the editor’s draft controls for subsequent changes to Basics. Import and demo remain available on the first screen. Returning to Basics must preserve prompts, workers, skills and stage order.

Use the same diagram and stage selection for setup, configured editing and revision inspection. During [setup](../plans/34-setup-projects.md), edit model, thinking and worker instructions inline or in the worker inspector. In a configured factory, the stage shows the effective model and opens the worker profile to edit those settings. Highlight the owner decision and keep rework connected to Build.

Use the validated comparison to inspect generated YAML in the editor. Keep Undo available while the inserted stage is selected. Require a separate Review setup or Review changes action before activation. Use the existing binding operation for an unchanged initial revision and the comparison-bound activation operation for edited files.

## Consequences

Setup and configured editing share validation, autosave, project identity and approval checks. A saved starting revision survives a canceled setup. Older create requests continue to default to medium thinking. A new factory can select a different supported level up front.
