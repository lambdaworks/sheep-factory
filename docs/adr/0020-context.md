# ADR 0020. Follow the active project

Accepted on 2026-12-16. Revises the confirmation step in [ADR 0019](0019-project-navigation.md) and the entry point in [ADR 0011](0011-setup.md).

[ADR 0057](0057-herdr-spaces.md) extends this behavior for dedicated Factory tabs.

## Context

Herdr already supplies a local working directory. A second project selection on open and an empty Work screen before setup obscured the first useful action. The factory file was several clicks away from the workflow it defined. A permanent refresh control suggested that updates required a click.

## Decision

Resolve the local checkout on open and when the active Herdr context changes. Use the focused terminal, then the active tab's focused pane, then its shared terminal directory. See [ADR 0057](0057-herdr-spaces.md) for background spaces and mod tabs. The CLI resolves the Git root and validates the checkout. Open setup, the saved preview or the current work depending on the active revision. A manual selection overrides the current location until the context changes. Verify the returned project ID and root against the selection.

Keep project navigation separate from authorization. Rebuild inputs on a switch and ignore late responses. Bind, launch, review and activation remain explicit owner actions. A remote space never inherits a local checkout.

Order the sections Work, Factory and Improve. Give Factory three views. Visual shows the configured stages, their files and the owner decision. YAML uses the existing read-only source reader for the displayed revision. History provides inspection and undo. Put the full hash, import folder and complete file list with each revision in History. Keep the checkout path in Projects. Keep New run and its launch checks unchanged.

Use the existing polling loop and keep ⌘R for an immediate check. Only display connection information on failure. Polling the destination list reads the local cache and cannot start an SSH connection.

## Consequences

A project switch clears unsent input. The project name and picker stay visible during setup. When a project cannot be verified the panel cannot submit a command for it. The YAML view shows a stored file, so external edits become visible after a validated import.

[Iteration 19](../plans/19-context.md) · [Product specification](../specs/01-product.md#ui-1-project-and-intake)
