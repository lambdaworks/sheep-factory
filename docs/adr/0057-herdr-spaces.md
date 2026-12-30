# 0057 Open a project from Herdr Spaces

Accepted on 2026-12-23. Extends [ADR 0020](0020-context.md) with a project-bound tab.

## Context

The command palette opens an overlay tied to the focused terminal. A user working in another space needs to see decisions and return to a specific project. Herdr owns its shipped sidebar and tab bar. Both belong to the active layout.

## Decision

Integrate into the active personal layout during normal installation. Reuse the existing Spaces and Tabs slots, pointing them at validated, managed copies of the local mods. This preserves the window, saved sizes, theme, keyboard shortcuts and adjacent plugin controls. Keep the original modules untouched. Herdr replaces its shipped layouts at startup, so leave those alone and keep the command palette available everywhere.

Record the layout name and original mod pair with the panel. On upgrade, refresh the copies from the originals. On removal or a move to another compatible layout, restore only the references that still point at Sheep Factory. Back up changed files and refuse to overwrite concurrent edits. Retire the previous generated layout only when the installation marker and content digest match.

Resolve each local space using the focused terminal and the active tab’s focused pane. When the tab has no focused pane, use its terminals’ shared directory. Hide the indicator if they disagree. A mod tab has no working directory. Use the other terminals in its space when they agree on one directory. Hide the indicator if their directories disagree. Fall back to the launch folder when no terminal directory is available. Recheck the folder before rendering or opening a cached indicator. Once opened, a dedicated Factory tab keeps its checkout when focus moves. A deliberate project selection in the tab changes which project is visible. Use the visible pane and project IDs to suppress alerts for that project only. The palette overlay continues to follow focus.

Read all visible local checkout paths in one `panel spaces` request. Use a read-only store with existing machine and checkout identity checks. Observation cannot enroll a checkout, migrate the database, recover jobs or run Git hooks. A factory file at the checkout root or under `.factory` also permits a setup shortcut before enrollment. Remote spaces stay outside this local read.

Use the project counts setting for activity and alerts. [ADR 0069](0069-activity.md) supersedes this preference with a separate setting. Establish an initial baseline without sending alerts for outstanding work. When improvement evidence is unavailable, show an unknown total and keep the last verified comparison IDs. Continue tracking delivery decisions independently. Send one Herdr notification when a new decision appears outside the project's Factory tab. Keep the title in the local notification and pass only navigation identifiers between views. A short-lived route targets the space and project. A fresh Inbox read must still contain the expected delivery version or eligible comparison. A stale decision returns to the Inbox. Keep unsent gate answers and approvals in progress when a navigation request arrives. Consume the request and leave the decision available in the Inbox.

## Consequences

Herdr updates may change the host source. Refresh the managed copies on install. Keep the current layout usable if the installer encounters an unfamiliar version. Herdr delivers the action through the mounted sidebar. The Inbox remains authoritative when a notification expires, the app closes or the user switches layouts.

The space menu is a popup that closes when an item is chosen. Herdr cancels a closing copy's unfinished tasks, and a tab opened by that popup could lose its first read and wait forever. The popup therefore only posts the request. The permanent sidebar copy receives it as a mod command and opens the tab.
