# Open Factory compatibility

[Documentation](README.md) · [Configuration rules](specs/04-factory.md) · [Operating guide](operations.md) · [Phase 47](plans/47-conformance.md)

Sheep Factory reads [Open Factory 0.2.0](https://github.com/warpdotdev/open-factory-spec/blob/131a6e04ef01c287967a0470a55a9cf48b05b907/SPEC.md) at commit `131a6e04ef01c287967a0470a55a9cf48b05b907`. It runs a subset of that specification on one Mac. The version label alone does not identify the rules, because earlier upstream commits also declare 0.2.0.

| Pinned input | SHA-256 |
| --- | --- |
| Upstream schema bundle | `800e048e4ad2baa24dd4906866eec6c6405b8ea615e3273e7f9c3a29196b1625` |
| [Reminders example](../examples/reminders/factory.yaml) revision | `6a36091eed946ec8a23a20a62c7ab4e487ddc886ff21fa659b597b0687cac871` |

## Supported declarations

The [conformance test](../test/integration/conformance.test.ts) checks every row in this table through the CLI, the Desktop import preview, the Desktop editor and a launch attempt. It fails when this page and the behavior differ.

| Result | Meaning |
| --- | --- |
| Runs | The factory can be activated and can start work. |
| Kept, never started | The factory runs. This trigger is preserved with a warning and never starts work. |
| Blocked at launch | The factory can be activated. A run that needs this declaration is refused before any work starts. |
| Blocked at import | The files are valid and can be stored for inspection. The whole factory cannot be activated while the declaration is present. |
| Unresolved | A required source is missing. The factory cannot be activated. |
| Rejected | The files are invalid for the pinned version. |

**Add from** shows where a new definition can be created. Files that already exist can be edited in Desktop under Source, except for auxiliary files that are not YAML or Markdown.

| Declaration | Result | Add from | Notes |
| --- | --- | --- | --- |
| Workers, skills and a linear workflow | Runs | Desktop or disk | Workers with one Foreman, one Build and an independent Review. |
| `x-` extension fields | Runs | Desktop or disk | Preserved. Only `x-herdr` and `x-sheep-task` have an effect. |
| Scorers for tasks, stages and workers | Runs | Disk | Names must be unique. Scores never approve a patch. |
| UTC schedule triggers | Runs | Desktop or disk | Each trigger needs permission on each Mac and for each generation. |
| Local `custom` event triggers | Runs | Desktop or disk | Sent with `event emit` on the same Mac. The same permission rules apply. |
| GitHub webhook sources and triggers | Runs | Disk | Pull requests, issues and pushes with a verified signature. You supply each request to `webhook receive`. You [set up the relay](webhook-relay.md). |
| Triggers from other providers | Kept, never started | Desktop or disk | Includes GitHub triggers in a factory without a GitHub webhook source. |
| Other webhook sources | Blocked at import | Disk | Bearer tokens, URL tokens and other signature schemes. |
| Native macOS runner | Runs | Disk | Architecture must match when declared. |
| Linux container runner | Blocked at launch | Disk | |
| Windows runner | Blocked at launch | Disk | |
| Runner setup commands | Blocked at launch | Disk | Setup scripts never run. |
| `cursor` write hooks | Runs | Desktop or disk | macOS only. Command hooks for `preToolUse`, run [before a patch is applied](specs/02-runtime.md#hooks). Other events are blocked at launch. |
| Other hook formats | Blocked at import | Desktop or disk | Includes the removed `sheep-paths-v1`. A non-strict source is also blocked. |
| Network policy | Blocked at import | Desktop or disk | |
| Managed secrets | Blocked at import | Desktop or disk | Worker secrets used by MCP servers run. Other secrets are blocked. |
| MCP servers on workers | Runs | Desktop or disk | Needs `x-herdr-tools`, approval on each machine, and secrets or sign-in there. See [MCP servers](specs/02-runtime.md#mcp-servers). |
| MCP servers at the top level, on scorers or as automation overrides | Blocked at import | Desktop or disk | Declare them in `workerDefaults` or `worker.md`. |
| Worker harnesses | Runs | Desktop or disk | Codex, Claude Code, Pi and OpenCode on macOS. Pi and OpenCode use OpenAI models. MCP tools require Codex. |
| Unknown worker harnesses | Blocked at import | Desktop or disk | Choose a supported harness type. |
| Several repositories | Blocked at import | Desktop or disk | Use one repository that is not deferred. |
| Skills with auxiliary files | Blocked at import | Disk | Use a standalone `SKILL.md`. System files such as `.DS_Store` are ignored. |
| Git imports without a selected source | Unresolved | Desktop or disk | Choose a local checkout or mirror for each source. |
| Warp-hosted components | Unresolved | Desktop or disk | |
| Benchmark suites without local limits | Blocked at import | Disk | Add the [`x-herdr` limits and frozen builder](specs/04-factory.md#offline-benchmark-suites). |
| Another schema version | Rejected | Desktop or disk | |
| Missing references | Rejected | Desktop or disk | |

More limits outside the table:

- An automation that sets `model`, `harness`, `runner`, `secrets` or `requiredRepos` imports, but each occurrence is held until the override is removed.
- `integrations`, `cloudProviders` and harness `auth` block the factory at import. [Sign in to each harness on the execution machine](guide.md#worker-harnesses).
- YAML anchors, aliases and merge keys are rejected. Repeat the value instead.
- `checks: []` under `x-herdr` runs without automated checks. See [ADR 0065](adr/0065-content-repositories.md).

A YAML or Markdown file in a resource folder that matches no upstream path, such as `webhooks/alerts.yml`, has no effect. `factory validate`, the import preview and the Factory page name the file and the expected path. The warning never changes the revision.

Three supported features have their own suites.

| Feature | Limits | Test |
| --- | --- | --- |
| Ordered routes, nested scopes, gates and direct reports | One stage can write. Direct starts are read-only. | [Blueprints](../test/integration/blueprints.test.ts), [gates](../test/integration/gates.test.ts) |
| Git imports from a selected local source | Reads committed files and never fetches. Shared prompt files, blueprint customizations and routers are unavailable. | [Components](../test/integration/components.test.ts) |
| Benchmarks | Two revisions or two builder configurations, using a frozen offline builder. Results do not measure live models. | [Benchmarks](../test/integration/benchmark.test.ts) |

## Platforms

| Environment | Support |
| --- | --- |
| macOS | Desktop, CLI and model workers. Needs the macOS sandbox, Git and Command Line Tools. |
| Linux | Remote runner without model workers, so it can't take runs yet. Needs non-setuid Bubblewrap. Codex is unavailable. |
| Windows | Unavailable. |

## Move a factory to another checkout

1. Commit the factory folder and push it. A clone receives workers, prompts, skills, automations, scorers and suites.
2. In the clone, open Sheep Factory and choose the discovered folder, or run `node "$cli" factory import .factory --bind`. The revision digest matches the original when the files match.
3. Review and authorize each schedule and event trigger again. Sign in to each harness separately if this is another Mac.

Drafts, permissions, credentials, run history, evidence and scores stay on the original Mac. An `enabled: true` automation in Git does not authorize it anywhere.

## Migrate a local schedule

Follow [Convert a UTC daily task](operations.md#convert-a-utc-daily-task). The original schedule stays enabled until the reviewed file is activated. Activation pauses it, so the two never run the same occurrence. Authorize the new trigger to resume. Schedules in other time zones stay local because a fixed UTC time cannot follow daylight saving changes.

## Recover

| Situation | What happens | What to do |
| --- | --- | --- |
| A save was interrupted | The next Desktop action or `factory status`, `import`, `bind` or `refresh` rolls back the partial save. Edits made since the interruption stay. | Review the draft and save again. |
| A file changed outside Desktop | Activation stops and lists the file. | Choose the disk version, the draft or the combined text, then review again. |
| A run stopped while Core was offline | The run waits for inspection. | Choose Resume. It looks up the original terminal and does not launch the stage twice. |
| An approval or answer is out of date | It is refused and the run stays as it was. | Refresh and decide on the current evidence. |
| An activation was a mistake | History keeps earlier revisions. | Restore one under **Factory → History**. Authorize its triggers again. |

[Back up the private store](guide.md#back-up-and-inspect-a-copy) before an upgrade. Opening an older store also saves a copy before migrating it.

## Known gaps

- No live GitHub delivery has been received through a relay. The checks use synthetic signed requests.
- Two [real Codex runs](plans/47-conformance.md#real-codex-runs-on-2026-12-22) have exercised an event, branches chosen at a gate and by Codex, recovery of a stopped coordinator, rework, review and scoring. Recovery of a Codex stage that itself fails has only run against a stand-in program.
- Codex runs on a ChatGPT subscription record no cost.
- Remote Linux runners have been tested in a container, not on a separate Linux computer. See [the two-host results](plans/36-remote-control.md#verified-on-2026-12-22).
- One unsupported declaration in the **Blocked at import** group stops the whole factory, even if nothing uses it.
- [Comparing configurations with live models](plans/48-live-trials.md) has only run against a stand-in Codex.
