# Sheep Factory implementation guide

The [user guide](guide.md) walks through every panel and CLI workflow. Start with [project setup](guide.md#set-up-an-unbound-checkout) or the [local revision walkthrough](guide.md#approve-and-undo-a-local-change). See the [operating guide](operations.md) for local projects, daily schedules, generated experiments and remote access over SSH.

For code changes, use the [task map](../AGENTS.md), [architecture guide](architecture.md), [state machines](state-machines.md) and [verification commands](#verification).

## How to use each iteration

1. Open the plan and read the linked specification sections. Review proposed decisions that affect the work.
2. Turn the acceptance checks into failing tests or a reproducible manual demonstration.
3. Implement the smallest path that passes them. Keep later capabilities disabled.
4. Run previous checks. Record the commands, results, fixture revision and any machine-dependent gaps in the plan.
5. Check off only verified outcomes. Update the specification and decision record if implementation changes the contract.

Use isolated fixtures for automated checks. A fake adapter can verify recovery logic. A real Core or Desktop milestone also requires a machine-level demonstration. Keep private task text and credentials out of committed evidence.

## Verification

Use Node 24.12 or newer. The development version is pinned in [.nvmrc](../.nvmrc). Run these commands from the repository root.

```sh
npm ci
npm run doctor
npm run verify
```

| Command | Coverage |
| --- | --- |
| `npm run check` | Biome, source rules, documentation, generated files and TypeScript. |
| `npm run lint` | Check Biome rules, duplicate imports and the [comment policy](adr/0048-code-comments.md). |
| `npm run format:check` | Check formatting with Biome. Use `npm run format` to apply it. |
| `npm run test:unit` | Focused tests beside the source modules. |
| `npm run test:integration` | Temporary repositories, SQLite, worker isolation and the Desktop controller. |
| `npm test` | Both offline groups. Use `node --test test/integration/delivery.test.ts` to run just one file. |
| `npm run verify` | Static checks followed by both offline groups. |
| `npm run test:live` | Local Herdr Core recovery, patch delivery, scoring with a stand-in and the panel bridge. |
| `npm run test:desktop` | Native rendering, installation and a review in a temporary Desktop window. Work, Factory, Automations, Improve, Machines and navigation screenshots stay in separate folders under `artifacts/screenshots/`. |
| `npm run test:visual` | Capture [the responsive screen matrix](plans/35-visual-verification.md) in private Desktop windows on macOS. For focused checks use `npm run test:visual -- F19 F20 W02` or preview affected screens with `npm run test:visual -- --changed --list`. |
| `npm run test:screenshots` | Capture setup, workflow editing and YAML in a private Herdr window. Run from a graphical macOS session. PNGs named for the screens in `docs/design.pen` stay in a new `artifacts/screenshots/workflow-*` folder. |

The full offline suite needs macOS, Git, Command Line Tools and access to the macOS sandbox. It uses synthetic work and local stand-ins. The live suites use real Core jobs. Run the two live suites separately.

On macOS, `test:desktop`, `test:visual` and `test:screenshots` open private Herdr windows in the background. They still require a graphical session and a `herdr-app` executable linked to the installed app bundle. To watch a test or use a standalone binary, pass `--foreground`, for example `npm run test:visual -- W02 --foreground`. For direct Node test runs, set `FACTORY_DESKTOP_FOREGROUND=1`.

The [provider TLS probe](../test/live/provider-live.ts) contacts an external host. The [SSH exercise](operations.md#remote-verification) requires a second Mac. The [Codex exercise](../test/live/codex-live.ts) uses real credentials and can incur charges. These three checks run only when you select them.

## Iteration order

| Plan | Requires | Observable result |
| --- | --- | --- |
| [01 Recover one Core job](plans/01-core.md) | None | Recover the same harmless job after a lost launch response. |
| [02 Persist runs and decisions](plans/02-store.md) | 01 | Restart a coordinator without losing events or duplicating work. |
| [03 Validate and snapshot a factory](plans/03-import.md) | 02 | Explain why a local factory can or cannot run before starting any agent. |
| [04 Deliver one local patch through the CLI](plans/04-delivery.md) | 03 | Complete a real bounded fix with independent checks and an owner decision. |
| [05 Review work inside Herdr](plans/05-panel.md) | 04 | Submit, inspect and decide a run without leaving the native panel. |
| [06 Measure real owner outcomes](plans/06-quality.md) | 05 | Display meaningful first-pass and shadow metrics with inspectable denominators. |
| [07 Investigate a threshold change](plans/07-threshold.md) | 06 | Show exactly which decisions a proposed threshold would change. |
| [08 Compare behavior on pinned tasks](plans/08-benchmarks.md) | 07 | Evaluate one builder instruction or skill edit under repeatable conditions. |
| [09 Approve and undo a local revision](plans/09-activate.md) | 08 | Let the owner change future runs and verify that rollback works. |
| [10 Separate project histories](plans/10-projects.md) | 09 | Operate two trusted repositories without mixing work or evidence. |
| [11 Schedule bounded local work](plans/11-schedule.md) | 10 | Create a paused recurring request and run it once per scheduled occurrence. |
| [12 Reconnect to a remote run](plans/12-remote.md) | 10 | Inspect a job on an enrolled machine without local fallback or duplicated work. |
| [13 Organize work and decisions](plans/13-work.md) | 09–12 | Find pending patch and factory decisions in one local queue. |
| [14 Set up and review a draft](plans/14-intake.md) | 13 | Correct launch issues, confirm a checked draft or save a paused schedule. |
| [15 Review a delivery attempt](plans/15-review.md) | 14 | Inspect progress and file changes while keeping current owner actions available. |
| [16 Review a factory change](plans/16-improve.md) | 15 | Follow a suggestion through paired evidence and owner review to production outcomes. |
| [17 Inspect a factory by stage](plans/17-factory.md) | 16 | Inspect the worker, prompt, skills and rules for a pinned revision. |
| [18 Switch projects and navigate by keyboard](plans/18-navigation.md) | 17 | Restore local context and distinguish cached remote runs from local work. |
| [19 Follow the active project](plans/19-context.md) | 18 | Open the focused checkout and inspect its workflow or YAML without manual refresh. |
| [20 Review file permissions](plans/20-file-permissions.md) | 19 | Describe a task, review suggested files or choose the exact paths manually. |
| [21 Edit factory files](plans/21-factory-editor.md) | 20 | Save private YAML and Markdown drafts and locate validation errors. |
| [22 Activate and restore](plans/22-manual-activation.md) | 21 | Review a diff, activate a manual revision or restore an earlier configuration. |
| [23 Edit settings visually](plans/23-visual-editor.md) | 22 | Change prompts, model settings and skills in the same draft as YAML. |
| [24 Discover Codex models](plans/24-model-discovery.md) | 23 | Choose a local model and spot incompatible settings before activation or delivery. |
| [25 Edit the factory in place](plans/25-inline-factory-editing.md) | 24 | Edit settings immediately and review an automatically saved draft. |
| [26 Make run creation explicit](plans/26-run-actions.md) | 25 | Follow Create run through file review to Start run. |
| [27 Start from the task](plans/27-task-intake.md) | 26 | Start a run directly and review the resulting patch. |
| [28 Edit stages, workers and skills](plans/28-workflow.md) | 27 | Assign workers and insert read-only stages in one workflow draft. |
| [29 Align setup and workflow editing](plans/29-setup-workflow.md) | 28 | Set up, inspect and edit one draft before activation. |
| [30 Project sidebar and component alignment](plans/30-project-sidebar.md) | 29 | Navigate by resource and edit the same draft in Visual and Source. |
| [31 Work screens](plans/31-work.md) | 30 | Start and schedule work, follow progress and review one attempt at a time. |
| [32 Factory screens](plans/32-factory.md) | 31 | Edit stages and shared definitions, resolve conflicts and review revisions by generation. |
| [33 Improve screens](plans/33-improve.md) | 32 | Investigate a suggestion, inspect quality and compare outcomes before and after activation. |
| [34 Setup and projects](plans/34-setup-projects.md) | 33 | Preview an import, try both demo scenarios, edit a workflow and inspect cached machine status. |
| [35 Visual verification](plans/35-visual-verification.md) | 34 | Check the native screens across the drawer, compact rail and expanded sidebar, including short windows and editor overlays. |
| [36 Run projects across Herdr machines](plans/36-remote-control.md) | 12, 34 | Configure a project's remote checkouts, distribute runs and review results from the Mac. |

Iteration 05 delivers a usable local factory. Iteration 07 shows the first evidence-backed suggestion. Iteration 09 completes the local improvement loop. Iterations 11 and 12 can proceed independently after project separation.

## Open Factory alignment · 36–48

See [what is supported](compatibility.md) for the current release. Start with the [Open Factory alignment review](open-factory-alignment.md) for the confirmed gaps, proposed decisions and priorities. Phases 36–40 and 42–47 are implemented. Phase 41 supports local custom events and verifies GitHub webhooks. The owner [sets up the relay](webhook-relay.md). Phase 48 is implemented and tested with a stand-in Codex. A live GitHub delivery check and a real model comparison remain open.

| Plan | Observable result |
| --- | --- |
| [36 Pin the specification and separate validation from execution](plans/36-compatibility.md) | Distinguish invalid definitions, unresolved references and unavailable runtime capabilities. |
| [37 Discover and create a factory in the repository](plans/37-factory-root.md) | Discover definitions in a fresh clone and create new factories in a reviewed folder. |
| [38 Save reviewed files and detect repository changes](plans/38-factory-files.md) | Round-trip edits between Desktop and Git while keeping active runs pinned. |
| [39 Author and validate automation files](plans/39-automations.md) | Create a portable automation from Visual or Source without starting work. |
| [40 Dispatch UTC cron and migrate daily schedules](plans/40-cron.md) | Run each authorized occurrence once and retain local schedules that cannot convert safely. |
| [41 Route provider events and authenticated webhooks](plans/41-events.md) | Start with local custom events, then route authenticated provider events and deduplicate delivery. |
| [42 Execute blueprint branches and preserve sessions](plans/42-blueprints.md) | Follow ordered transitions and keep inline stages in the enclosing worker session. |
| [43 Support multiple gates and targeted entry](plans/43-gates.md) | Pause for named decisions and start work at an eligible worker or stage. |
| [44 Enforce runner and hook requirements](plans/44-runners.md) | Explain whether a machine can satisfy a factory’s effective execution policies. |
| [45 Resolve shared components and imports](plans/45-components.md) | Resolve selected components reproducibly and explain every unresolved reference. |
| [46 Expand scorer targets and benchmark variants](plans/46-evaluation.md) | Compare named configurations with reproducible task, stage and worker evidence. |
| [47 Verify end-to-end compatibility](plans/47-conformance.md) | Publish verified support and migration instructions for the chosen upstream pin. |
| [48 Compare configurations with live models](plans/48-live-trials.md) | Measure two builder configurations with authorized, token-limited model calls. |
| [49 Review images and diagrams a run produces](plans/49-run-artifacts.md) | Show SVG and Mermaid results before the owner answers or accepts. |
| [50 Let workers use approved MCP servers on any machine](plans/50-mcp.md) | Use approved command and URL MCP servers from worker stages on any connected machine without loosening the sandbox. |

## Specification index

Each requirement prefix identifies a stable section. Follow the plan links for implementation tasks and verification.

| Specification | Sections | Iterations |
| --- | --- | --- |
| [Product and panel](specs/01-product.md) | UI | [05](plans/05-panel.md), [06](plans/06-quality.md), [07](plans/07-threshold.md), [08](plans/08-benchmarks.md), [09](plans/09-activate.md), [10](plans/10-projects.md), [12](plans/12-remote.md), [13](plans/13-work.md), [14](plans/14-intake.md), [15](plans/15-review.md), [16](plans/16-improve.md), [17](plans/17-factory.md), [18](plans/18-navigation.md), [19](plans/19-context.md), [20](plans/20-file-permissions.md), [21](plans/21-factory-editor.md), [22](plans/22-manual-activation.md), [23](plans/23-visual-editor.md), [24](plans/24-model-discovery.md), [25](plans/25-inline-factory-editing.md), [26](plans/26-run-actions.md), [27](plans/27-task-intake.md), [28](plans/28-workflow.md), [29](plans/29-setup-workflow.md), [30](plans/30-project-sidebar.md), [31](plans/31-work.md), [32](plans/32-factory.md), [33](plans/33-improve.md), [34](plans/34-setup-projects.md), [35](plans/35-visual-verification.md), [36](plans/36-compatibility.md), [37](plans/37-factory-root.md), [38](plans/38-factory-files.md) |
| [Core execution and recovery](specs/02-runtime.md) | RUN | [01](plans/01-core.md), [02](plans/02-store.md), [04](plans/04-delivery.md), [05](plans/05-panel.md), [08](plans/08-benchmarks.md), [12](plans/12-remote.md) |
| [Data and command contracts](specs/03-storage.md) | DATA | [02](plans/02-store.md), [03](plans/03-import.md), [04](plans/04-delivery.md), [05](plans/05-panel.md), [06](plans/06-quality.md), [08](plans/08-benchmarks.md), [09](plans/09-activate.md), [10](plans/10-projects.md), [11](plans/11-schedule.md), [12](plans/12-remote.md), [14](plans/14-intake.md), [15](plans/15-review.md), [16](plans/16-improve.md), [17](plans/17-factory.md), [20](plans/20-file-permissions.md), [21](plans/21-factory-editor.md), [22](plans/22-manual-activation.md), [23](plans/23-visual-editor.md), [24](plans/24-model-discovery.md), [25](plans/25-inline-factory-editing.md), [27](plans/27-task-intake.md), [28](plans/28-workflow.md), [29](plans/29-setup-workflow.md), [30](plans/30-project-sidebar.md), [31](plans/31-work.md), [34](plans/34-setup-projects.md), [36](plans/36-compatibility.md), [37](plans/37-factory-root.md), [38](plans/38-factory-files.md) |
| [Factory configuration and compatibility](specs/04-factory.md) | CFG | [03](plans/03-import.md), [04](plans/04-delivery.md), [06](plans/06-quality.md), [08](plans/08-benchmarks.md), [17](plans/17-factory.md), [21](plans/21-factory-editor.md), [23](plans/23-visual-editor.md), [24](plans/24-model-discovery.md), [25](plans/25-inline-factory-editing.md), [27](plans/27-task-intake.md), [28](plans/28-workflow.md), [29](plans/29-setup-workflow.md), [30](plans/30-project-sidebar.md), [36](plans/36-compatibility.md), [37](plans/37-factory-root.md), [38](plans/38-factory-files.md) |
| [Delivery and owner review](specs/05-delivery.md) | FLOW | [04](plans/04-delivery.md), [05](plans/05-panel.md), [14](plans/14-intake.md), [15](plans/15-review.md), [20](plans/20-file-permissions.md), [27](plans/27-task-intake.md), [28](plans/28-workflow.md) |
| [Shadow scoring and quality metrics](specs/06-quality.md) | QA | [06](plans/06-quality.md), [07](plans/07-threshold.md), [16](plans/16-improve.md), [27](plans/27-task-intake.md) |
| [Proposals and replay](specs/07-improvement.md) | IMP | [07](plans/07-threshold.md), [08](plans/08-benchmarks.md), [09](plans/09-activate.md), [16](plans/16-improve.md) |
| [Activation and rollback](specs/08-revisions.md) | REV | [03](plans/03-import.md), [09](plans/09-activate.md), [22](plans/22-manual-activation.md) |
| [Projects, schedules and remote execution](specs/09-expansion.md) | EXT | [10](plans/10-projects.md), [11](plans/11-schedule.md), [12](plans/12-remote.md), [18](plans/18-navigation.md), [19](plans/19-context.md), [27](plans/27-task-intake.md) |

## Architecture decision records

All records begin as proposed. Mark a decision accepted when the project adopts it. Document the date and rationale. If an accepted decision changes, add a new numbered record and link the superseded record in both directions. Keep historical reasoning intact.

- [0001 Run a local engine behind Herdr Desktop](adr/0001-desktop.md)
- [0002 Keep events and current state in SQLite](adr/0002-storage.md)
- [0003 Implement a versioned Open Factory profile](adr/0003-open-factory.md)
- [0004 Reconcile launches before retrying](adr/0004-execution.md)
- [0005 Separate worktree edits and owner authority](adr/0005-trust.md)
- [0006 Bind owner decisions to an exact candidate](adr/0006-gates.md)
- [0007 Measure recommendations in shadow mode](adr/0007-shadow.md)
- [0008 Compare changes on held-out work](adr/0008-experiments.md)
- [0009 Activate immutable local revisions with owner consent](adr/0009-activation.md)
- [0010 Keep intake and execution scoped to one machine](adr/0010-expansion.md)
- [0011 Review a local starter before binding](adr/0011-setup.md)
- [0012 Bind automation to a checkout and an owner account](adr/0012-machine.md)
- [0013 Generate one bounded edit from discovery evidence](adr/0013-generation.md)
- [0014 Put local owner decisions in Work](adr/0014-work.md)
- [0015 Review a delivery draft before starting work](adr/0015-review-run.md)
- [0016 Keep owner actions tied to the visible attempt](adr/0016-run-review.md)
- [0017 Share one comparison across Work and Improve](adr/0017-change-review.md)
- [0018 Inspect stage sources from the selected revision](adr/0018-blueprint.md)
- [0019 Keep navigation local to the checkout](adr/0019-project-navigation.md)
- [0020 Follow the active project](adr/0020-context.md)
- [0021 Review suggested file permissions before delivery](adr/0021-file-permissions.md)
- [0022 Private factory drafts](adr/0022-factory-editor.md)
- [0023 Manual activation and restore](adr/0023-manual-activation.md)
- [0024 One draft for Visual and YAML](adr/0024-visual-editor.md)
- [0025 Local Codex model discovery](adr/0025-model-discovery.md)
- [0026 Automatic drafts and inline editing](adr/0026-inline-factory-editing.md)
- [0027 Name the two run actions](adr/0027-run-actions.md)
- [0028 Scope work after launch](adr/0028-task-intake.md)
- [0029 Share local control schemas with editors](adr/0029-editor-schemas.md)
- [0030 Check schemas in the panel before saving](adr/0030-local-schema-check.md)
- [0031 Separate stage prompts from reusable workers](adr/0031-workflow-stages.md)
- [0032 Use one workflow draft during setup and later edits](adr/0032-setup-workflow.md)
- [0033 Use a project sidebar and one factory draft](adr/0033-project-sidebar.md)
- [0034 Keep feedback and evidence on the same attempt](adr/0034-work-review.md)
- [0035 Cache schedule rows for the open checkout](adr/0035-schedule-reads.md)
- [0036 Show the scope of a factory change](adr/0036-factory-review.md)
- [0037 Keep Source diagnostics aligned with the editor](adr/0037-source-diagnostics.md)
- [0038 Link enrolled machines per checkout](adr/0038-project-machines.md)
- [0039 Dispatch project runs across Herdr machines](adr/0039-remote-control.md)
- [0039 Separate portable definitions from executable plans](adr/0039-factory-compatibility.md)
- [0040 Create reviewed starters in the checkout](adr/0040-starter-destination.md)
- [0041 Discover repository factories and recover interrupted creation](adr/0041-repository-factory.md)
- [0042 Save reviewed factory files in the bound checkout](adr/0042-repository-saves.md)
- [0043 Keep automation definitions separate from dispatch](adr/0043-automation-definitions.md)
- [0044 Authorize UTC schedules per checkout](adr/0044-utc-schedules.md)
- [0045 Authorize custom events per checkout](adr/0045-local-events.md)
- [0046 Commit the selected route and verify session identity](adr/0046-blueprint-routing.md)
- [0047 Keep stage answers separate from patch authority](adr/0047-ordered-gates.md)
- [0048 Keep decisions out of code comments](adr/0048-code-comments.md)
- [0049 Check one machine for the entire delivery](adr/0049-runner-requirements.md)
- [0050 Pin shared components from owner-selected Git repositories](adr/0050-shared-components.md)
- [0051 Compare two builder configurations and score exact results](adr/0051-evaluation-scopes.md)
- [0052 Verify GitHub webhooks and leave the relay to the owner](adr/0052-github-webhooks.md)
- [0053 Limit live comparisons by trials and tokens](adr/0053-live-trials.md)
- [0054 Activate committed factory changes](adr/0054-committed-factory.md)
- [0055 Dismiss ended runs instead of deleting them](adr/0055-dismiss-runs.md)
- [0056 Check formatting and source rules with Biome and Oxc](adr/0056-biome.md)
- [0057 Open a project from Herdr Spaces](adr/0057-herdr-spaces.md)
- [0058 Preload pages and read only their data](adr/0058-page-loading.md)
- [0059 Disconnect a project without losing its history](adr/0059-disconnect-factory.md)
- [0060 Run Cursor-format hooks in a sandbox](adr/0060-cursor-hooks.md)
- [0061 Keep images and diagrams as run evidence](adr/0061-run-artifacts.md)
- [0062 Show each run as a worktree space and remove finished worktrees](adr/0062-run-tabs.md)
- [0063 Queue runs and limit only working runs](adr/0063-run-queue.md)
- [0064 Run approved MCP servers through a broker on every machine](adr/0064-mcp-servers.md)
- [0065 Let runs work on content repositories and design files](adr/0065-content-repositories.md)
- [0066 Show shortcuts on buttons and confirm decisions with two presses](adr/0066-button-shortcuts.md)
- [0067 Select a harness per worker and sign in on the execution machine](adr/0067-worker-harnesses.md)
- [0068 Keep screenshot evidence and revision choices together](adr/0068-preview-decisions.md)
- [0069 Separate Herdr activity from project counts](adr/0069-activity.md)
- [0070 Remove the reminders demo from the panel and CLI](adr/0070-remove-demo.md)
- [0071 Let rework feedback extend the work scope](adr/0071-rework-scope.md)

## Integration checks

On 2026-12-16 the following run passed all 119 checks with an SSH destination configured, including the isolated Desktop exercise, Core delivery, task scoring fixture and provider TLS connection. The Desktop exercise retained tree `c94014a41d2e24d6a100b1a405728d37959986fe`. [Live inference](plans/04-delivery.md) ran separately. [Remote verification](plans/12-remote.md) passed on two Macs. The [SSH exercise](operations.md#remote-verification) is opt-in.

```sh
npm run typecheck
SHEEP_FACTORY_LIVE_SSH=my-mac npm test -- test/live/remote-live.ts test/live/panel-desktop.ts test/live/panel-live.ts test/live/quality-live.ts test/live/delivery-live.ts test/live/provider-live.ts test/live/panel-native.ts
```

## Assumptions to verify

| Assumption | First check | Consequence if false |
| --- | --- | --- |
| Installed Core supports durable job identity and lookup | 01 | Keep ambiguous jobs in inspection |
| The selected adapter can protect owner state and enforce worker restrictions | 04 | Restrict execution to fake workers until isolation is available |
| A project has enough independently labeled cases | 07 | Keep collecting shadow evidence |
| The destination can authenticate and authorize a remote owner | 12 | Keep the bridge read-only |

The upstream [specification](https://github.com/warpdotdev/open-factory-spec/blob/main/SPEC.md) defines portable behavior. Local extensions and profile limits appear in [factory compatibility](specs/04-factory.md).
