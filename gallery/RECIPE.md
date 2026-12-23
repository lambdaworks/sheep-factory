# Sheep Factory

Sheep Factory is a Herdr Desktop panel for running a bounded task against a Git checkout and reviewing the resulting patch before retaining a local branch.

![Sheep Factory reviewing the reminders demo](preview.png)

Open **Sheep Factory** from the command palette while a local Git checkout is focused. The overlay opens at 820 by 700 and uses the current Herdr theme. Work lists runs and review gates. Factory shows the workflow, sources and revisions. Improve shows experiments and quality metrics.

**New run** takes a task and acceptance criteria. With the reminders demo, the panel can run without model credentials. Work shows progress and opens the patch, check output and review findings. Request rework, discard the run, or retain the reviewed patch as a local branch. The Machines picker links only enrollments granted by the destination.

The mod lives in `mods/sheep-factory/`. Its `mod.json` registers the palette entry with `mod.open`. Native GPUI views use the focused terminal’s checkout and call the separately installed Node runtime through Herdr’s `exec` API. The runtime uses Git, `hc`, private local storage and a worker sandbox. Remote project actions use SSH after explicit enrollment. Codex uses a separate Factory sign-in or configured Core credential.

Follow [the release instructions](HERDR.md) to install the runtime and configure the panel. A Gallery copy can open the panel and show setup instructions until the runtime is installed. On compatible personal layouts, the installer adds a sheep beside local factory spaces. Click it to open a dedicated tab in the same layout. Enable **Project counts on this Mac** to see activity and receive review notifications. The command palette remains available in every layout.

Done when the configured mod passes `herdr-app check`, opens from the palette in a separate Git checkout, and the reminders demo reaches an owner review. Removing the panel leaves Factory state available for reinstall.
