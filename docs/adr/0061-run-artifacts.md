# 0061 Keep images and diagrams as run evidence

Accepted on 2026-12-25 for [Phase 49](../plans/49-run-artifacts.md). Extends [the trust boundary](0005-trust.md).

## Context

An image or diagram can be the result the owner needs to judge. It may not belong in the repository. Workers return text, so they can write SVG and Mermaid but not PNG.

## Decision

Return artifacts in the stage result. That result is already stored by digest and included in the evidence an approval covers, so artifacts need no separate storage or migration. The run records their names and where to read them. An artifact never enters the patch or branch.

Convert Mermaid with `beautiful-mermaid`, pinned to an exact version. The official converter needs a browser. Replace CSS variables with colors and remove the web font, because Herdr does not support them. Accept only listed SVG elements and rebuild the file from the parsed result. Run both steps in the existing sandbox without network access.

Herdr loads images from paths inside its own folder. Write previews to `data/sheep-factory-previews` there, keep the newest 60 and redraw any that are missing.

Show artifacts from the panel only. The live model comparison keeps its existing build output, so its plans and digests are unchanged.

## Consequences

The converter depends on `elkjs`, which uses the EPL-2.0 license. Its text is included in the third-party notices. Gantt charts and some other diagrams show their source. An SVG with `use`, filters, embedded images or animation also shows its source. Runs on another machine do not send artifacts to the owner's Mac yet. PNG images need a separate rendering step.
