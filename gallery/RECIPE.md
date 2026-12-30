# Sheep Factory

A panel for running a small team of AI workers on one change at a time. You describe the change and how to check it. The workers prepare a patch in a separate Git worktree, test it and review it. You read the patch and decide whether to keep it as a local branch.

![Sheep Factory workflow editor with stages from Scope to your Decision](preview.png)

**This mod needs a separate download.** The panel is the front end for the Sheep Factory runtime. Without the runtime it opens and tells you to install it. [Install the latest release](https://github.com/lambdaworks/sheep-factory/releases/latest), which adds both the runtime and this panel. If you use the release installer, do not copy the mod from this folder as well.

**Before you add it:** the mod runs a local Node program through `exec`. That program reads the focused Git checkout, runs Git and Herdr Core, and creates worktrees and branches. A run sends the task, project file names, selected file contents and review evidence to your model provider. This uses your plan or can incur charges.

## What you see

- An overlay, 820 by 700, opened from the command palette. It adds nothing to your layout.
- **Sidebar, left:** the project name at the top, then **New run** and three groups. Work has Inbox, Runs and Schedules. Factory has Workflow, Workers, Skills, MCP servers, Automations, Settings and History. Improve has Suggestions, Experiments and Quality. **Machines** sits at the bottom. The sidebar is 188 px wide. It shrinks to icons below 768 px or when you collapse it, and becomes a drawer below 520 px.
- **Main area, right:** a title bar with a back button, the page, and a footer with the actions for that page.
- **A review:** tabs for Patch, Checks & review, Decisions and Timeline & details. The patch shows added and removed lines per file. The footer has **Discard**, **Request rework** and **Accept**.
- **New run:** what should change, how you will know it works, and each worker with its model and a Ready status.
- Colors come from your current Herdr theme.

## How it behaves

- The panel follows the focused local terminal and opens the Git checkout around it. Closing the panel does not stop a run.
- **Working:** the run appears in Inbox, and **View live** shows its numbered stages.
- **Blocked or needs you:** a question or a finished patch moves to **Needs you**. New projects also send a Herdr notification with the task title.
- **Done:** an accepted patch shows its branch name under **Retained branch**. Your checkout and remotes stay unchanged.
- **Failed:** the run shows the reason and keeps its evidence.
- **Accept** stays unavailable while a check fails or the review has a blocking finding.
- Keys: `⌘K` projects, `⌥⌘1` to `⌥⌘3` sections, `⇧⌘N` new run, `⌘R` refresh, `⌘/` all shortcuts. In a review, `⌘E` requests rework, `⌘⌫` discards and `⌘↩` pressed twice accepts.

## Built from

- One mod, `mods/sheep-factory/`, with `place: "none"`, an overlay and a palette entry that calls `mod.open`. It has no layout and no `keys.json`.
- Native views from `gpui-kit` and `gpui-base`. `main.js` holds the controller, `ui.js` the frame, `views/` the pages and `icons/` the SVG art.
- From `herdr`: `theme`, `settings`, `panes`, `terminals`, `run`, `exec` and `writeTextFile`. It runs commands such as `space.new`, `space.select`, `tab.new`, `tab.select`, `pane.focus` and `terminal.peek`.
- `bridge.js` runs the installed Node runtime with `exec` and reads JSON back. The installer writes the paths to `config.js`. They are empty in this folder.
- The runtime uses Git, Herdr Core (`hc`), local storage and the macOS sandbox. Workers run through Codex, Claude Code, Pi or OpenCode with your own sign-in.
- On supported personal layouts, the release installer also adds a sheep beside each local project that has a factory.

## Watch out

- You cannot rebuild the runtime from this recipe. Install the release, or build it from the [source](https://github.com/lambdaworks/sheep-factory).
- It needs an Apple Silicon Mac, Git and Node 24.12 or newer. The panel keeps using the Node version that ran the installer.
- macOS can block Herdr from Desktop, Documents and Downloads. Select **Allow** when it asks, or turn the folder on in **System Settings → Privacy & Security → Files and Folders**. Until then the panel waits 30 seconds and shows an error.
- The checkout needs at least one commit. Runs start from the latest commit, so uncommitted changes are left out.
- Real tasks have been tested with Codex only.
- **Accept** creates a local branch. It does not merge or push.
- Keep the folder name `sheep-factory`. The palette entry and installer depend on it.

## Done when

- `herdr-app check` passes on the installed mod.
- **Sheep Factory** opens from the command palette in a Git checkout and offers to set up a factory.
- After setup, **New run** shows every worker as Ready.
- A small task reaches **Inbox** with a patch, check results and a review.
- **Accept** shows a branch name, and `git status` in your checkout is unchanged.

See the [install guide](HERDR.md) for upgrades, removal and remote runners.
