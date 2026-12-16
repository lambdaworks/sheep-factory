# ADR 0015. Review a delivery draft before starting work

Accepted on 2026-12-16. Extends [ADR 0011](0011-setup.md) and [ADR 0014](0014-work.md).

[ADR 0021](0021-file-permissions.md) updates file selection and adds an optional model request before review. The validation and launch rules still apply.

## Context

A file picker returns absolute paths. A delivery needs a bounded set of exact project paths, including a regression test absent from the base commit. Finding the Codex executable alone also leaves the owner's sign-in and worker isolation unverified. Discovering those issues on Start delivery makes it difficult to tell whether a run exists.

## Decision

Keep task text, acceptance and file scope visible in New run. Offer the native picker for existing files and editable names for new files. Suggest a regression test only when the owner chooses to add one. Keep task metadata and stage limits in Advanced settings.

Use the private panel request file to check a draft on explicit review. Share delivery validation with the engine. The panel displays the normalized scope, exact base, revision, limits, checks and credential method. No secret or executable path is returned as a credential result. A daily preview validates the schedule and displays upcoming times without requiring a free delivery slot or a signed-in worker.

## Consequences

The owner confirms an immediate start or a paused schedule in a separate action. Going back preserves the draft. Changing the checkout clears it. A changed base, revision or generation invalidates the displayed preview on refresh. Review does not reserve capacity. Start checks current conditions again and retains the existing request receipt and worktree rules. A successful readiness check cannot guarantee provider access or model availability.

[UI-1](../specs/01-product.md#ui-1-project-and-intake) · [Panel bridge](../specs/03-storage.md#panel-bridge) · [Iteration 14](../plans/14-intake.md)
