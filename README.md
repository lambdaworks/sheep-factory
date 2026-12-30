<h1>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/images/logo-on-dark.svg">
    <img alt="Sheep Factory" src="docs/images/logo-on-light.svg" height="40">
  </picture>
</h1>

Build and run a team of AI workers with Sheep Factory, a plugin for Herdr Desktop. Choose who does each step, what they check and when they need your input. Keep the workflow in your Git repository alongside the work.

[Install](#install-the-desktop-panel) · [Run your first task](#run-your-first-task) · [User guide](docs/guide.md) · [CLI](docs/guide.md#deliver-a-local-patch)

![Sheep Factory workflow editor showing a strategist revising previews before a writer drafts the post and an editor reviews it](docs/images/readme-preview.png)

## How it works

A **factory** is a workflow you can reuse. Edit it visually or change the YAML and Markdown in `.factory/`. Give each worker its own instructions, model, skills and tools. Add a question wherever you want the run to pause. Your answer can send the work back for another pass or move it to the next stage.

Each run starts from a specific commit and factory revision. Workers prepare changes in a separate Git worktree. You can close the panel and keep working. By default, Herdr notifies you when a question or review needs your attention.

## Two example workflows

### Fix a checkout bug

A customer retries a checkout after a timeout and gets two orders. The foreman finds the affected files, an analyst traces the duplicate write and the builder adds a fix and a regression test.

![A running checkout fix with Scope and Diagnose complete, Build running, and independent checks and review queued](docs/images/readme-run.png)

Sheep Factory runs the new test against the original commit so you can see whether it catches the bug. It runs the project checks on the patch, then a separate reviewer inspects the diff. Failing checks or blocking findings prevent acceptance.

### Prepare a launch post

In the [social post workflow](docs/images/readme-preview.png), a strategist proposes two launch cards. If neither fits the brief, choose **Revise preview** and explain what to change. Once you pick a design, the writer prepares the caption and image, and the editor reviews both.

![Final review of an Orbit launch post with the exported dark mode PNG, caption file, check results and review actions](docs/images/readme-review.png)

**Accept** keeps the result on a local branch. **Request rework** sends your feedback to the workflow. **Discard** closes the run without keeping the patch. Accepting leaves your checkout and remotes untouched. You decide when to merge or publish.

## Install the Desktop panel

You need an Apple Silicon Mac, Herdr Desktop and Core, Git, Node.js 24.12 or newer and the macOS sandbox. Follow the [release instructions](HERDR.md#install-a-release) or install from a clone of this repository with `herdr-app` and `hc` on your `PATH`.

```sh
npm ci
npm run panel:install
```

Open **Sheep Factory** from the Herdr command palette in a Git checkout with at least one commit. In a [supported Spaces layout](HERDR.md#open-a-factory-from-spaces), you can also right-click the project and choose **Add factory…**.

### Worker harnesses

Choose **Codex**, **Claude Code**, **Pi** or **OpenCode** as the default in **Factory → Settings → Defaults**. You can override it for individual workers. Sign in through the installed CLI on the Mac that runs the worker. If you already use a subscription, open **Manage harnesses** to check access. Workers using MCP tools require Codex.

[Sign-in commands and supported accounts](docs/guide.md#worker-harnesses) · [Source installation and removal](HERDR.md#install-from-source)

## Run your first task

1. [Set up a factory](docs/guide.md#set-up-an-unbound-checkout). Review the starter workflow or import an existing factory. The starter includes a foreman, builder and reviewer.
2. Choose **New run**. Describe the change and how to verify it. Check the workers before selecting **Start run**. Providers receive task details, file names, selected file contents and review evidence. Model calls can incur charges.
3. Open **Work → Inbox** to answer questions or **Review patch** to inspect the files, checks and findings. After acceptance, **Retained branch** shows the local branch name.

## Explore further

- [Edit workers and routes](docs/guide.md#inspect-a-factory) or [add questions to a workflow](docs/operations.md#ordered-questions-and-report-targets).
- [Schedule recurring work](docs/operations.md#repository-schedules), [trigger runs from events](docs/guide.md#author-an-automation) or [configure remote runners](docs/operations.md#configure-project-runners-in-desktop).
- [Inspect quality](docs/guide.md#inspect-quality) and [compare factory revisions](docs/guide.md#compare-builder-behavior) using past decisions and offline experiments.
- See which parts of the [Open Factory Spec](https://github.com/warpdotdev/open-factory-spec) Sheep Factory [supports](docs/compatibility.md).

## Verify

Use the [pinned Node version](.nvmrc). Before opening a pull request, run `npm ci`, `npm run doctor` and `npm run verify`. Include the results in your pull request. See the [task map](AGENTS.md) and [verification guide](docs/README.md#verification) for focused tests, native screenshots and live checks.

## License

[Apache-2.0](LICENSE) · [Third-party notices](THIRD-PARTY-NOTICES)
