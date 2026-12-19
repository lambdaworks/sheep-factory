# 0033 Use a project sidebar and one factory draft

Accepted. Extends [0032](0032-setup-workflow.md).

## Context

Top tabs, a workflow inspector and a second file tree each offered a different way to reach the same definition. Choosing a worker could mean opening its instructions or assigning it to a stage.

## Decision

Use the project sidebar in [design.pen](../design.pen) for destinations. The toolbar selects a resource and its Visual or Source view. Only a stage's assignment control changes its worker. The expand button switches between the sidebar and an icon rail on wide panels. Compact panels show navigation in a drawer above the mounted workspace. Full factory source uses the entire panel and provides a return path to the originating section. Setup keeps its guided sequence. History opens immutable files.

Keep a single draft and validation result for all editable resources. Split the source of a conventional `factory.yaml` at its final top-level `blueprint` key. Reconstruct the file before checking, saving or reviewing it. Fall back to the whole file when that boundary is ambiguous. Keep full factory source available through the actions menu.

Allow workers to exist without an assignment. Deleting a worker that owns stages requires a compatible replacement and confirmation. Apply reassignment and deletion together, including the worker's local skills. Protect the foreman and retain shared skills.

## Consequences

The sidebar can collapse without losing editing context. Source diagnostics need a line offset and a route to the full file for problems outside the current section. Reviewing any section shows the complete draft. Only activation changes future deliveries.
