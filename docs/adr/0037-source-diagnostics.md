# 0037 Keep Source diagnostics aligned with the editor

Accepted on 2026-12-19. Revises the presentation in [0030](0030-local-schema-check.md).

## Context

Adding an error marker beside the native scrollbar changed the editor width. A separate message below the editor made it hard to locate the error in the code. Desktop exposes the native editor’s selection in UTF-16 offsets but provides no line decorations, row rectangles or scroll offset.

## Decision

Keep the native editor responsible for text, selection, undo and syntax highlighting. Place it in a clipped viewport with one fixed-width scrollbar. Use a shared display grid for the viewport, wrapped lines, autocomplete and diagnostic overlays. Disable folding to keep the line map stable. Keep validation and saving independent of display geometry.

The header links to the first issue and cycles through all issues. Each affected row has one alert. Group lines on long scrollbars and retain the messages of all issues in a group. Selecting a red segment opens its first issue. Use the existing section offset to open diagnostics in the correct source.

## Consequences

Errors can appear without changing the width or adding a second scrolling area. Glyph positions and wrapping are estimates based on 13 px Menlo. Unusual glyph widths, tabs or changes in the native wrap algorithm can introduce drift. Use the gutter for alerts on wrapped or complex lines and restrict token coloring to simple unwrapped values. Navigation uses the source offsets regardless of the visual estimate.

Compare the native captures with **02N** when updating Desktop or editor typography. Prefer native row decorations and scroll metrics if the host exposes them in future.
