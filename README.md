<h1>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/images/logo-on-dark.svg">
    <img alt="Sheep Factory" src="docs/images/logo-on-light.svg" height="40">
  </picture>
</h1>

Sheep Factory is a Software Factory plugin for Herdr Desktop based on Open Factory Spec.

![Sheep Factory reviewing a patch in Herdr Desktop](docs/images/readme-preview.png)

## Why Sheep Factory

Coding agents write changes quickly. Checking those changes is the slow part. Sheep Factory runs every task through the same steps and stops for your decision before anything lands.

- **You see the evidence for every patch.** The patch is built in a private worktree. Your project's tests run in a sandbox, and new tests also run against your current commit so you can see they catch the original problem. A separate reviewer agent checks the diff. A failing suite blocks acceptance.
- **Nothing lands without your approval.** Accept the patch as a local branch, ask for rework with a reason, or discard it. Your checkout, index and remotes stay as they were.
- **The workflow is a set of files you own.** A *factory* defines which agents work on a task, their instructions and models, and the steps they follow. It is plain YAML and Markdown in your repository, based on the [Open Factory Spec](https://github.com/warpdotdev/open-factory-spec). Edit it visually or as source, review the diff, activate it and roll it back.
- **Your decisions improve the workflow.** Sheep Factory tracks how often patches pass on the first try and how often you agree with the reviewer. It suggests changes and lets you compare two factory versions offline. Nothing changes until you approve it, and every activation can be undone.

## How a run works

1. In **New run**, describe the change and how to check it.
2. The **foreman** agent picks the relevant files from the pinned commit.
3. The **builder** agent writes the patch in a detached worktree.
4. Sheep Factory runs your tests on the patch, and runs any new tests on the original commit for comparison.
5. The **reviewer** agent inspects the diff and reports findings.
6. The run waits in **Work → Inbox** until you accept it, request rework or discard it.

Accepting keeps the patch on a local branch named after the worktree, such as `herdr/fix-duplicate-reminders`. If the name is taken, Sheep Factory adds `-2`, `-3` and so on. Use the name shown in **Retained branch** to review the patch with `git diff HEAD <branch>` and merge it when you're ready.

## What's included

| Area | What you can do |
| --- | --- |
| **Work** | Start runs, review patches and checks, and decide. Follow history, live progress and scheduled tasks. |
| **Factory** | Edit workers, prompts, models, skills, routes and automations visually or as source. Review every change, browse revisions and restore earlier ones. |
| **Improve** | Inspect quality metrics, investigate suggested threshold changes, run offline A/B experiments and approve or undo changes. |
| **Schedules and automations** | Run tasks on UTC schedules, as daily local tasks or on local custom events. |
| **Remote runners** | Send runs over SSH to other machines you've enrolled, and review them from your Mac. |
| **Command line** | Run everything from the terminal or a script with `node src/cli.ts`, including a JSON interface, backup and restore. |

## Install the Desktop panel

**From a release:** download the versioned archive and follow [Herdr Desktop releases](HERDR.md). The same page explains upgrades and how to set up a remote runner.

**From source:** make `herdr-app` and `hc` available on your `PATH`, then run this from a clone of this repository:

```sh
npm ci
npm run panel:install
```

Open **Sheep Factory** from the Desktop command palette, or toggle it with `herdr-app do mod.open '{"name":"sheep-factory"}'`. Rerun the installer after moving the checkout or changing Node. Run `npm run panel:uninstall` to remove it. Your history and accepted branches stay in place.

The installer writes to `$HERDR_APP_HOME/mods/sheep-factory` when that is set, otherwise `$XDG_CONFIG_HOME/herdr-app/mods/sheep-factory`, or `~/.config/herdr-app/mods/sheep-factory` by default. It integrates with a supported personal layout in place and keeps your shortcuts. If you installed before with `XDG_CONFIG_HOME` set, see [moving from the old default directory](HERDR.md#move-from-the-old-default-directory).

### Open Sheep Factory from Spaces

To add a factory, right-click a local Git space and choose **Add factory…**. From an open Sheep Factory panel, press **⌘K** and choose **Set up factory** beside the project. Both routes open [setup](docs/guide.md#set-up-an-unbound-checkout). The repository needs at least one commit.

The normal install adds a sheep beside local factory spaces in your current compatible personal layout. Click it to open the project in a dedicated tab. New projects show activity and receive review notifications with task titles by default. Change **Activity & notifications** under **Factory → Settings → Defaults**. Herdr protects its built-in layouts, where the panel remains available through the palette. See [Herdr Spaces](HERDR.md#open-a-factory-from-spaces) for supported layouts and removal.

## Run your first task

Set up a factory for a local Git checkout as described above, then sign in to a [worker harness](docs/guide.md#worker-harnesses). Model workers send task data to their provider and can incur charges.

1. Choose **New run**. Describe what should change and how to verify it, then select **Start run**. You can close the panel. The run continues in the background.
2. When the patch reaches **Needs you**, open **Review patch**. Look at the diff, the test that fails on the original code, the passing suite and the reviewer's findings.
3. Choose **Request rework** to send it back with a reason, or **Accept** to keep the patch on a local branch.
4. Open **Improve → Quality** to see how your decisions were scored.

The [user guide](docs/guide.md#review-a-run) explains each screen. To run a task from the terminal, see [Deliver a local patch](docs/guide.md#deliver-a-local-patch).

## Concepts

| Term | Meaning |
| --- | --- |
| **Factory** | A folder of YAML and Markdown that defines how tasks run: workers, stages, routes, skills and scoring. It defaults to `.factory/` in your checkout. |
| **Worker** | An agent role with its own instructions, skills, model and thinking level. The starter factory has a foreman, a builder and a reviewer. |
| **Blueprint** | The ordered stages a run goes through, such as Scope → Build → Review, with optional routing between them. |
| **Delivery** | One run of one task, pinned to a specific commit and factory revision. |
| **Gate** | A point where a delivery waits for you. Each decision applies only to the evidence you reviewed. |
| **Revision** | A saved snapshot of a factory, identified by its digest. **Activation** chooses the revision that future runs use, and **Undo** restores the previous one. |

## Documentation

| Read | For |
| --- | --- |
| [User guide](docs/guide.md) | Walkthroughs of the panel and CLI: setup, editing factories, quality, experiments, approval and recovery |
| [Operating guide](docs/operations.md) | Projects, schedules, launch agents, generated experiments and remote access over SSH |
| [Herdr Desktop releases](HERDR.md) | Installing a release, upgrading and setting up remote runners |
| [Compatibility](docs/compatibility.md) | Which Open Factory features are supported, before you import an existing factory |
| [Product specification](docs/specs/01-product.md) | The owner workflow and panel design |
| [Implementation guide](docs/README.md) | Plans, specifications and architecture decision records |

## Development

The [task map](AGENTS.md) points each kind of change to its code and focused test. The [architecture guide](docs/architecture.md) traces a request through the system, and [state machines](docs/state-machines.md) describe the run lifecycle.

### Worker harnesses

Choose Codex, Claude Code, Pi or OpenCode in **Factory → Settings → Defaults**. Override an individual worker under **Workers → Execution**. Sign in with your subscription in the [installed CLI](docs/guide.md#worker-harnesses) on the execution Mac. **Manage harnesses** shows local account status and the command for each CLI.

### Verify

Use Node 24.12 or newer. The development version is pinned in [.nvmrc](.nvmrc). From the repository run:

```sh
npm ci
npm run doctor
npm run verify
```

| Command | Coverage |
| --- | --- |
| `npm run check` | Biome, source rules, documentation, generated files and TypeScript. |
| `npm run lint` | Check Biome rules, duplicate imports and the [comment policy](docs/adr/0048-code-comments.md). |
| `npm run format:check` | Check formatting with Biome. Use `npm run format` to apply it. |
| `npm run test:unit` | Focused tests beside the source modules. |
| `npm run test:integration` | Temporary repositories, SQLite, worker isolation and the Desktop controller. |
| `npm test` | Both offline groups. Use `node --test test/integration/delivery.test.ts` to run just one file. |
| `npm run verify` | Static checks followed by both offline groups. |
| `npm run test:live` | Local Herdr Core recovery, patch delivery, scoring with a stand-in and the panel bridge. |
| `npm run test:desktop` | Native rendering, installation and a review in a temporary Desktop window. Work, Factory, Automations, Improve, Machines and navigation screenshots stay in separate folders under `artifacts/screenshots/`. |
| `npm run test:visual` | Capture [the responsive screen matrix](docs/plans/35-visual-verification.md) in private Desktop windows on macOS. For focused checks use `npm run test:visual -- F19 F20 W02` or preview affected screens with `npm run test:visual -- --changed --list`. |
| `npm run test:screenshots` | Capture setup, workflow editing and YAML in a private Herdr window. Run from a graphical macOS session. PNGs named for the screens in `docs/design.pen` stay in a new `artifacts/screenshots/workflow-*` folder. |

The full offline suite needs macOS, Git, Command Line Tools and access to the macOS sandbox. It uses synthetic work and local stand-ins. The live suites use real Core jobs. Run the two live suites separately.

On macOS, `test:desktop`, `test:visual` and `test:screenshots` open private Herdr windows in the background. They still require a graphical session and a `herdr-app` executable linked to the installed app bundle. To watch a test or use a standalone binary, pass `--foreground`, for example `npm run test:visual -- W02 --foreground`. For direct Node test runs, set `FACTORY_DESKTOP_FOREGROUND=1`.

The [provider TLS probe](test/live/provider-live.ts) contacts an external host. The [SSH exercise](docs/operations.md#remote-verification) requires a second Mac. The [Codex exercise](test/live/codex-live.ts) uses real credentials and can incur charges. These three checks run only when you select them.

### Contributing

Issues and pull requests are welcome. Before opening a pull request, run `npm run verify` and say which other checks you ran. Follow the conventions in the [task map](AGENTS.md). For example, the code has no comments, and non-obvious decisions are recorded in [`docs/adr/`](docs/adr/).

## License

Sheep Factory is licensed under [Apache-2.0](LICENSE). [Third-party notices](THIRD-PARTY-NOTICES) cover the bundled dependencies and schemas.
