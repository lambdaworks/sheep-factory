# Iteration 18. Switch projects and navigate by keyboard

[Documentation](../README.md) · Requires [17 Inspect a factory by stage](17-factory.md) · [ADR 0019](../adr/0019-project-navigation.md)

## Scope

[Projects and keyboard navigation](../specs/01-product.md#ui-6-projects-and-keyboard-navigation) · [Cached destination view](../specs/09-expansion.md#cached-destination-view)

Let an owner move between checkouts, return to a review and check the age of a remote snapshot without sending a command to another machine.

## Implementation order

1. Open Projects above the current page. Search local paths and registered destinations. Keep the full path, availability, capacity and count sharing visible.
2. Save navigation in memory by project ID and checkout path. Read the selected checkout, verify its identity and ask the owner to confirm the path before restoring the view.
3. Separate remote snapshots from local controls. Show the timestamp, machine and command for fetching newer data. Invalidate the view if the enrollment changes.
4. Add shortcuts and a footer guide. Return focus to the originating control after closing a view.

## Acceptance checks

- [x] Search handles mixed case and duplicate names. Enter requires one match and a nonempty query.
- [x] Dismissing Projects restores the draft and its validation message. Switching projects drops drafts, pending actions and unsent feedback.
- [x] Returning to a bound checkout restores its section from fresh data. Missing selections fall back to the section. A changed review or revision resets the tab or stage.
- [x] A cached destination shows the time of observation and offers no local delivery or approval controls. Back returns to the same search.
- [x] In Desktop, switch from Revisions to the reminders checkout and back. Confirm both paths and recover Improve and Revisions respectively.

## Verification

Run the checks separately in a graphical macOS session.

```sh
npm run check
npm test -- test/live/panel-live.ts
npm run test:desktop
```

The [Projects screenshot](../images/18-projects.png) shows the two disposable checkouts and a seeded destination cache. The Desktop walkthrough uses demo workers and invokes the panel's shortcut handlers programmatically. It makes no SSH or paid model calls.

On 2026-12-16, formatting, lint and type checks passed. All 124 offline tests and the live Core panel check passed. The graphical checks initially timed out at startup alongside the offline suite. Both passed in a separate run of `npm run test:desktop` through Herdr Core, bringing the total to 127. Both walkthroughs retained the second patch with tree `c94014a41d2e24d6a100b1a405728d37959986fe`.
