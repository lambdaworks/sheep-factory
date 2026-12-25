# 49 Review images and diagrams a run produces

**Implemented · 2026-12-25** · Follows [43 Ordered stage gates and entry targets](43-gates.md)

Let a worker return images and diagrams with its result, so the owner can see them before answering a question or accepting a patch.

[Delivery](../specs/05-delivery.md) · [Storage](../specs/03-storage.md) · [Trust](../adr/0005-trust.md) · [Decision](../adr/0061-run-artifacts.md)

## Decision

An artifact belongs to the run. It is private evidence, separate from the patch and the checkout. Start with formats a worker can already write as text: SVG and Mermaid. Generating PNG images is a later phase, because workers have no image tools.

## Scope

Analysis and build stages can return up to four artifacts. Each has a name, a type (`svg` or `mermaid`), its source and a text description. Limit each source to 65,536 characters. Direct read-only reports can include them too.

- Keep the source in the stored stage result. The run evidence covers that result, so a question or an approval covers the exact artifacts shown. Rework starts a new set and keeps the earlier one in history.
- Pass the source and description to later stages, so a reviewer can check them. Leave out sources beyond 96 KB in total and say so.
- Show artifacts under the report that produced them and in an **Artifacts** tab on the final review. Open one to see it at full size with its source.
- Preview SVG files that a build adds or changes in the same way.
- **Save a copy…** writes one artifact to a folder the owner picks, without replacing a file. It never changes the patch or branch. A file that belongs in the repository must be part of the patch, where it is reviewed and checked.

A preview is a convenience. If it cannot be drawn, show the source and the reason. The run continues and the owner can still decide.

## Safety

Worker output is untrusted. Check each SVG before showing it. Reject scripts, event handlers, embedded HTML, document type declarations, external references and style imports. Limit its dimensions and element count. Convert and check in a separate process with the existing sandbox, no network and a time limit.

Continue to show images in Markdown reports as links. Never load an image from the web.

Pin the converter version. Draw a preview only from the stored source, and check that source against its digest first.

## Findings

Tested on 2026-12-25 in a private Herdr Desktop 0.1.21 home with `beautiful-mermaid` 1.1.3.

| Question | Result |
| --- | --- |
| Can Mermaid become SVG without a browser? | Yes, for the flowchart, sequence and state diagrams tested. A small flowchart took 82 ms on the first call. |
| Are all diagram types supported? | No. A Gantt chart was rejected. An incomplete flowchart produced an image without an error. |
| Does Herdr draw the output? | Not as produced. It relies on CSS variables and imports a web font, so shapes were black. It drew correctly after replacing the variables with colors and removing the import. Text used a serif font. |
| Where can Herdr load images from? | Only its own folder in this test. Absolute paths showed nothing. Previews need a private copy there. |
| Can an SVG reach the network or other files? | No request arrived from a style import, an image or a script, and a `file://` image was not drawn. Keep the checks above, because a Herdr update could change this. |

The converter and its two dependencies use 11 MB. The version is pinned.

## Acceptance checks

- [x] A planning stage returns a Mermaid diagram. The owner sees it above the answer field.
- [x] A build stage returns an SVG. The owner sees it before accepting the patch.
- [x] Changing an artifact invalidates an earlier question or approval.
- [x] Reject every unsafe SVG case above. Show the reason and draw nothing.
- [x] An unsupported or broken diagram shows its source and does not fail the run.
- [x] Discarding a run leaves no artifact in the checkout. Accepting one does not add an artifact to the branch.
- [x] Runs saved before this phase still open and can be decided.
- [x] Removing a preview regenerates the same one from its source.

## Not included

Runs on another machine do not send artifacts to the owner’s Mac. A stage inside a child scope passes its artifacts within that scope. Its closing stage can return the ones the owner should see.

## Verification

Run `node --test src/delivery/preview.test.ts test/integration/artifacts.test.ts test/integration/artifact-view.test.ts`. In a graphical macOS session, run `node --test test/live/panel-artifacts.ts` and `npm run test:visual -- G19 G20 G21 G22 G23 820x700`. No real model has returned an artifact yet.

## Later phase

Create PNG images, such as a social card from a brand template. This needs a rendering step with fixed inputs, fonts and size. Decide it separately. Until then, a workflow that needs a photo or a finished card ends with a visual brief.

## Design

W27–W27c on page **05 Work** of [Pencil](../design.pen) show an artifact beside a question, at full size, in the final review and when a preview fails.

Return to the [implementation guide](../README.md).
