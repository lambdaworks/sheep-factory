# Factory configuration and compatibility

[Documentation](../README.md) · [ADR 0003](../adr/0003-open-factory.md) · [ADR 0005](../adr/0005-trust.md) · [ADR 0006](../adr/0006-gates.md)

The importer uses [Open Factory 0.2.0](https://github.com/warpdotdev/open-factory-spec/blob/131a6e04ef01c287967a0470a55a9cf48b05b907/SPEC.md). The [pin](../../vendor/open-factory/0.2.0/pin.json) records the upstream commit and file checksums. The [MIT license](../../vendor/open-factory/0.2.0/LICENSE) accompanies the schemas. The runtime and Desktop build verify the same twelve schemas and license before compiling validators. See [ADR 0039](../adr/0039-factory-compatibility.md).

```mermaid
flowchart TD
    Tree[Factory tree] --> Parse[Parse YAML and Markdown]
    Parse --> Schema[Validate declared version]
    Schema --> Resolve[Resolve references and defaults]
    Resolve --> Graph[Validate graph and authority]
    Graph --> Local{Supported on this machine?}
    Local -->|Yes| Pin[Snapshot resolved inputs]
    Local -->|No| Stop[Keep source and explain blockers]
    Pin --> Review[Owner review and machine preflight]
```

## Local starter

The [starter generator](../../src/factory/starter.ts) writes six files under a private `starter-*` folder in Factory storage. They define the factory, three workers, a builder prompt and a local task scorer. The repository metadata uses owner `local` and the checkout folder name. The panel defaults to that name, model `gpt-6.2-sol`, medium thinking, three attempts and a shadow threshold of 8.8.

New Desktop starters keep a private working copy until confirmation. The [destination check](../../src/factory/destination.ts) accepts the default `.factory/` or an empty folder within the verified project. Creation resolves the written tree and compares its digest to the reviewed candidate before binding. See [ADR 0040](../adr/0040-starter-destination.md).

The blueprint routes scope to implementation and independent review, with an owner gate for acceptance, rework or discard. It uses `node-test` and `herdr-checks-v1`. The [setup command](03-storage.md#panel-bridge) validates the generated files through the same profile as an imported directory. It returns the directory and revision digest. A repeated request with the same identity and payload returns the original receipt. A fresh creation request after binding fails as stale.

## Repository discovery

Offer `.factory/factory.yaml`, root-level `factory.yaml` and other tracked definitions present in this checkout. Skip links and nested repositories. Discovery never imports, binds or starts work. External imports remain read-only.

See [ADR 0041](../adr/0041-repository-factory.md) for selection and interrupted creation.

## CFG-1 Supported profile

[Open Factory compatibility](../compatibility.md) lists the tested result for each kind of declaration. This section defines the rules behind it.

The [resource matcher](../../src/factory/resources.ts) selects the single-file schema. Source edits stay private until the owner confirms a [reviewed save](08-revisions.md#rev-5-repository-saves). Visual controls are available only for a locally executable workflow. The last column describes the current execution profile.

| Resource | Read and preserve | Edit | Execute |
| --- | --- | --- | --- |
| `factory.yaml` and `x-herdr` | Versioned YAML and extension fields | Source and Visual | One non-deferred checkout, trusted checks and local controls |
| Blueprint and `stages/*.md` | Ordered edges, nested scopes, gates and prompt files | Source, plus Visual for local stages | Ordered routes, nested read-only scopes, one Build and an independent Review with a disposition gate |
| `workers/*/worker.md` | Worker roles, defaults, instructions and overrides | Source and Visual | Local workers with one foreman |
| Shared and worker-local skills | Preserve files including auxiliary bytes | Source for YAML and Markdown, Visual for standalone skills | Standalone skills with local precedence |
| `automations/*/automation.md` | Frontmatter, trigger declarations, target references and prompt | Source and Visual | UTC schedules require a separate machine grant |
| `webhooks/*.yaml` | Ingress definitions | Source | GitHub signatures only. Other modes are blocked |
| `runners/*.yaml` | Platform requirements and worker overrides | Settings → Runners, Workers → Execution, Source | [Machine check before launch](02-runtime.md#runner-and-hook-requirements) |
| Hooks, network and credential requirements | Preserve declarations and check local references | Source | Blocked if effective requirements cannot be enforced |
| `imports/*.{yaml,yml}` and shared components | Preserve selectors, overrides, settings and export manifests | Settings → Imports and Source | [Pinned local Git exports](#shared-components) |
| `scorers/*/scorer.md` | Names, targets, labels and rubrics | Source, plus Visual for local scoring | Task, stage and worker scorers with independent defaults |
| Benchmark suites and tasks | Validate target, task inventory and named configurations | Source for YAML | [Paired offline suites](#offline-benchmark-suites) for two revisions or two named builder configurations |

### Shared components

The [local Git policy](../adr/0050-shared-components.md) implements a subset of [Open Factory 0.2.0 shared components](https://github.com/warpdotdev/open-factory-spec/blob/131a6e04ef01c287967a0470a55a9cf48b05b907/SPEC.md#41-shared-factory-components). Use **Factory → Settings → Imports** or the setup import preview. Supply a trusted local checkout or bare mirror for each repository identity. Unresolved imports block execution, including unreferenced automations. An import cannot authorize network access or supply its own local path.

- Name the alias with `imports/<alias>.yaml` or `.yml`. Reserve `warp` and `team`. Use a shorthand or structured Git source. A single declared forge supplies the default. Resolve a full lowercase 40-digit commit, branch, tag or the selected repository's HEAD. A branch wins over an equally named tag. Select a relative subdirectory with `path`. Reject traversal, links and non-regular selected files.
- Choose bundles from `warp-factory-component-exports.yaml`, per-kind `include` names or globs, and optional exclusions. Reject missing bundles, unmatched includes, empty selections and ambiguous identities. Keep shared documents within 1 MiB each and selected content within 8 MiB. Select shared skills as standalone exports. Embedded skill directories inside a shared worker block resolution. Worker-local skills in the factory take precedence.
- Reference a selected component with `alias/name`. A same-source parent uses a plain name. A structured cross-source parent must identify one explicit import with a matching revision selector and directory. Reject cycles. Workers, runners, automations and scorers materialize under `@alias/name` unless extended locally. A direct reference still requires the standalone instance. A file at the canonical override path inherits that same component.
- An extending worker keeps the shared prompt. Text parameters fill `{{name}}` slots. The local body fills `{{additional_instructions}}`. Reject unknown or missing required slots. Merge compatible worker harness fields. Switching harness type resets inherited fields. Inherit omitted automation triggers and recheck the effective target, permissions and runner.
- Apply settings in order, replacing each authored top-level key. A shared blueprint at `blueprints/<name>.yaml` supplies an inline graph with optional staffing. Recheck the expanded graph with the normal local rules. Shared prompt files, blueprint parameter and gate patches, hosted components and routers are outside this profile.
- Pin each selected commit and the exact documents it contributes. The editor separates local instructions from effective instructions and shows inherited automation triggers. Changing a declaration requires resolving it again. **Check for updates** reads the bound folder and selected Git sources. Review the commit and source and effective diffs before activation. A stored revision never follows a branch.

### Automation definitions

Each `automations/<name>/automation.md` identifies an automation by its folder. The frontmatter holds its optional display label, enabled flag (default true), triggers and target. Markdown after the closing fence supplies the run prompt. Preserve original bytes through import and review. A folder rename appears as a removal and addition in the diff. A display label change keeps the same identity.

Require one or more triggers. Only a resolved shared definition may supply inherited triggers. Use `schedule` with `cron_fired` and a UTC cron expression. Each schedule name must be unique and at most one may omit a name. Event triggers accept a provider, event and optional mapping of filters that must all match. Preserve unrecognized providers and show a warning. A GitHub event needs a [GitHub webhook source](../operations.md#github-webhooks). A custom event uses `provider: custom` and a user-defined event name. Match the name exactly and require every filter to match an own top-level field with the same scalar value and type. A missing required field fails even when the expected value is null. Extra fields are ignored. Unsupported predicates block delivery for that trigger. See [local event intake](09-expansion.md#local-event-intake).

A worker target defaults to the foreman. Inherit the worker’s effective harness and runner, replace declared secret lists and MCP server maps, and combine required repositories. A stage target must exist in the blueprint and excludes worker selection and per-run overrides. Before switching, show any settings the user would remove.

The enabled flag travels with the file. Import, editing, review and activation never add a machine schedule or authorize delivery. The active revision supplies the UTC schedules visible in Work. Authorize enabled schedules without filters or run overrides. Each direct stage grant also requires a verified accepted source run. The optional `x-sheep-task` mapping carries a task type, acceptance criteria, per-stage seconds and optional bug ID through a reviewed daily conversion. The Markdown body supplies the task. See [ADR 0043](../adr/0043-automation-definitions.md) and [ADR 0044](../adr/0044-utc-schedules.md).

### Reading a compatibility result

`factory validate DIR` returns a digest and manifest for readable trees. The `valid` flag covers the declared schema and local semantic checks. The `executable` flag means the current profile can produce an execution plan. Machine permissions, credentials and capacity still require preflight.

| Diagnostic | Meaning | Next action |
| --- | --- | --- |
| `invalid` | Syntax, schema or cross-file failure | Correct the file or reference |
| `unresolved` | A required source or export could not be resolved | Select the matching local Git repository, check the ref and selectors or supply local definitions |
| `unsupported` | Runtime limitation or unsupported schema version | Inspect the source. A version with no validator cannot be declared valid. |
| `warning` | Advisory such as the deprecated `agentDefaults` alias | Review before editing. Execution can proceed if no blocker remains. |

An inspection manifest contains the sorted file hashes, source digest, pin and diagnostics. It cannot be bound or dispatched. The CLI accepts valid source-only imports without `--bind`. Desktop can also retain malformed or unresolved definitions for correction in Source. A structural read failure such as a symlink or oversized tree stops discovery. Inspecting and saving a draft do not update the checkout or activate a revision.

The [example factory](../../examples/reminders/factory.yaml) uses the local profile. Its versioned `x-herdr` mapping has these fields. The [factory controls schema](../../schemas/sheep-factory.schema.json) defines them.

| Field | Allowed values |
| --- | --- |
| `version` | Required when the mapping is present. Use `1`. |
| `maxAttempts` | Positive integer. Defaults to 3. |
| `checks` | Distinct IDs. The initial trusted registry contains `node-test`, which maps to `node --test`. An empty list means no automated checks. |
| `shadowThreshold` | Optional number from 0 to 10. Omission disables shadow predictions. |
| `shadowSamplingRate` | Percentage from 0 to 100 for the local evaluator. Defaults to 100. |

The [task scorer](../../examples/reminders/scorers/delivery/scorer.md) uses `scopeMode: task` and a nonempty Markdown rubric. Its model comes from the scorer or `scorerDefaults.model`. Supply distinct label values on both sides of the 0–1 passing score. A label equal to the passing score passes. Set `samplingRate` from 0 to 100 to sample completed tasks independently of the pre-decision evaluator. The local `herdr-checks-v1` classifier has fixed clean and needs-work semantics. Use a Codex scorer for a custom rubric.

Declare several scorers with unique names. Each sets exactly one of `scopeMode: task`, `stages` or `workers`. Unknown targets are `invalid`. Scorers and targets from [pinned shared components](#shared-components) resolve like local ones. Missing imports and model routers stay `unresolved`. A scorer's own `runner` remains `unsupported`. `herdr-checks-v1` accepts the task, the Build stage or a worker assigned only to Build. Other targets need a scorer model. The first task scorer in path order supplies the task score shown in Work. See [ADR 0051](../adr/0051-evaluation-scopes.md) and [scoped results](06-quality.md#scoped-results).

The check and worker adapter versions identify the local configuration profile. Validation checks supported settings without contacting a provider. Resolve `workerDefaults.harness.type` and each worker’s override to `codex`, `claude-code`, `pi` or `opencode`. Changing type requires a model and clears inherited thinking. A shorthand `model` selects Codex. Pi and OpenCode accept a bare OpenAI model or an `openai/` prefix. Reject repository credentials. Delivery verifies each selected installation, local access and isolation at launch. See [ADR 0067](../adr/0067-worker-harnesses.md).

The local delivery profile uses one builder stage and one gated review stage. The minimal example below can be extended with [ordered routes and nested scopes](#branching-and-scope-boundaries). Accept equivalent names only if role bindings remain unambiguous. Report unsupported graphs separately from invalid upstream graphs.

## CFG-2 Validation order

1. Parse YAML as data. Reject duplicate keys, path escapes, symlink escapes and ambiguous resource identities.
2. Select schemas by declared version. Resolve references locally. Validate `x-herdr` with the [local schemas](#editor-schemas). Report file, field path, severity and corrective action for each failure.
3. Resolve worker defaults independently of scorer defaults. Allow at most one of `model` or `harness` in defaults. If neither is present, each worker needs its own setting or a resolved inheritance source. Apply upstream replacement, inheritance and null rules before checking local capabilities.
4. Resolve all worker, repository, skill, prompt and scorer references. Require the root worker to be the foreman. Reject `spawnableBy` with a blueprint.
5. Check reserved names, sibling edges and reachability of `end`. Preserve conditional edge order. Reject any route that bypasses the owner gate.
6. Validate effective permissions, supported execution options and trusted check bindings. Reject unknown `x-herdr` controls. Preserve unrelated extension metadata without granting capabilities.
7. Hash a canonical manifest of sorted relative paths, file hashes, resolved settings, adapter versions and trusted check identities. Store immutable content. A later edit requires another import.

An omitted network setting never expands machine permissions. An explicit deny policy requires enforceable isolation. Fail before worker launch if the machine cannot enforce a declaration.

## CFG-3 Blueprint excerpt

This excerpt omits factory metadata, repository bindings, worker defaults and worker files. The [complete example](../../examples/reminders/factory.yaml) uses a file for the implementation prompt. Herdr runs independent checks between the builder and reviewer. This example asks for a regression test because it addresses a specific bug. A new starter accepts general tasks, including documentation changes, without requiring a new test file.

```yaml
blueprint:
  worker: foreman
  start: { to: scope }
  stages:
    scope:
      worker: foreman
      prompt: State the expected behavior and a reproducible failing case.
      to: implement
    implement:
      worker: builder
      prompt: Reproduce the failure, add a regression test and fix the cause.
      outputs: Patch and reproduction steps.
      to: review
    review:
      worker: reviewer
      prompt: Check the patch against the reported failure and look for missed cases.
      outputs: Findings with supporting evidence.
      gates:
        disposition:
          prompt: Inspect the diff, independent checks and findings.
          outputs: Choose accept, rework with feedback, or discard.
      to:
        - stage: implement
          when: The owner requested rework.
        - stage: end
          when: The owner accepted or discarded the patch.
```

Same-worker stages use the enclosing session. A different worker receives a child run with explicit inputs and returns validated outputs. Keep gate answers separate from worker text. The [delivery rules](05-delivery.md) constrain edge selection.

### Branching and scope boundaries

`start.to` and stage `to` accept one sibling name or an ordered list of `{stage, when}` entries. An unconditional destination uses a string. Stage names are globally unique. Each entry must reach the end of its own scope. A nested stage has `start` and `stages` in place of a leaf prompt. Its worker cannot be an ancestor. Naming the same worker on a leaf runs that stage inline.

The local profile starts with Foreman scope. A root route may branch before or after Build. Every path to disposition passes through the sole writer and independent checks. A nested `end` returns to the parent. A root off-path leaf that ends its workflow may run as a read-only report. See [the routing decision](../adr/0046-blueprint-routing.md).

### Stage gates and direct entry

Declare each gate under a unique key in the stage’s `gates` mapping. Supply `prompt` and `outputs`. Omit `when` to always ask. Reserve `disposition` for the last, unconditional gate on independent review. Visual edits preserve the order and the protected decision. See [ordered questions](05-delivery.md#ordered-stage-questions-and-direct-reports).

The local profile can run a custom worker with task context or run a standalone stage with a verified patch and checks. The stage must have no additional input requirements. The supported input descriptions are `Accepted patch and check results` and `Patch and checks`, with an optional final period. A missing input declaration uses the same evidence bundle. Builder and reviewer authority always requires the full workflow.

## Snapshot contents

The manifest includes the raw file digests, resolved stage prompts, workers, effective skill paths, check identities, profile versions and schema pin. Paths are relative and sorted. Input bytes contribute to the digest even when parsed settings are identical. Absolute source paths and import times stay outside the digest.

Discovery captures each recognized resource in CFG-1, including unreferenced stage Markdown and auxiliary skill files. It ignores unrelated project files. A skill's frontmatter name must match its directory. Use standalone skills without auxiliary files. The importer rejects symlinks on resource paths, YAML aliases, duplicate keys and unsupported controls. Use UTF-8 definitions of at most 1 MiB each and 8 MiB in total. Discovery limits traversal to 4,096 resource entries and 32 directory levels.

Use [the CLI](../../README.md) to compare the latest imported paths with the active revision. Editing the source alone leaves both stored versions unchanged. A fixture checks its pinned manifest, adapter versions, trusted check definitions and referenced objects before dispatch.

### Inspecting a snapshot

[Blueprint](01-product.md#ui-5-factory) uses the same ordered stage bindings as delivery. Inline prompts link to `factory.yaml`. File prompts link to the path declared in the stored YAML. A worker skill with the same name as a shared skill replaces it for that worker. Both files remain in the pinned source list. Inspection leaves the canonical manifest unchanged.

## Offline benchmark suites

See the [test fixture generator](../../test/support/benchmark-fixture.ts) and [walkthrough](../guide.md#compare-builder-behavior). The importer applies both pinned Open Factory schemas, then validates these local restrictions.

- Put `suite.yaml`, `builder.mjs` and `tasks/<slug>.yaml` under `benchmarks/<suite>/`. Use distinct suite names. Slugs start with a lowercase letter or digit and contain up to 64 lowercase letters, digits, underscores or dashes.
- Target the builder through `worker` or its blueprint `stage`. Whole-task scope and alternate correctness scorers need another adapter. See [named configurations](#named-configurations) for model and harness variants. List every task exactly once in `tasks` in execution order, with 1–100 entries.
- Give each task a title, prompt, success criteria and one `startingRepoRefs` entry for the declared forge and repository. Use a full 40-digit commit in shorthand or structured form. The object must be a local commit before execution.
- Each task's `x-herdr` requires `version: 1`, a stable `bugId`, `files`, `checks` and `acceptance`. List up to 32 existing UTF-8 modules with ordinary paths such as `src/save.mjs`. Use letters, digits, dashes and underscores in each component. Inputs are limited to 1 MiB per file and 16 MiB serialized per suite. Both test fields contain standalone Node test source with imports relative to the module tree root. The coordinator supplies each independently as `frozen.test.mjs`.
- Export a default function from `builder.mjs`. It receives `{ instructions, prompt, files }` with a path-to-source map. A configuration comparison also supplies `harness`. Return the [delivery build payload](../../src/delivery/protocol.ts) with a summary and an array of edits. Each edit specifies an allowed path, replacement content or null for deletion, and an executable flag. Keep stdout free for the result.

The suite's local controls are illustrated below. Keep the limits explicit even for exploratory runs. A repetition runs both arms once per task. Use 1–10 repetitions, 1–1,000 total trials and 1–60,000 milliseconds per trial. The model cost ceiling is nonnegative. Omit only the protocol for exploratory work. An optional integer `protocol.observationWindow` sets the size of the [production follow-up](08-revisions.md#follow-up) and must be at least `minPairs`.

```yaml
x-herdr:
  version: 1
  taskFamily: record identity
  discovery:
    - id: invoice
      bugId: billing-1
      prompt: An invoice webhook was processed twice.
  repetitions: 2
  timeoutMs: 10000
  maxTrials: 8
  costCeilingUsd: 0
  protocol:
    metric: acceptance
    minPairs: 2
    minGain: 0.5
    maxLosses: 0
    maxCheckRegressions: 0
```

### Named configurations

A suite can declare exactly two uniquely named `configurations`. The first is the baseline. Each may override the builder once with `model` or `harness`. Omit `workers` to keep the builder's current settings. A `model` override uses the Codex default reasoning level, as it does for a worker.

```yaml
configurations:
  - name: Current
  - name: Smaller
    workers:
      - worker: builder
        harness: { type: codex, model: gpt-5-mini }
```

Resolution reports any other count, another worker, a harness other than `codex` or explicit credentials as `unsupported`. Duplicate names and identical settings are `invalid`. The builder program receives the resolved `harness` with its usual input. A suite with configurations cannot also compare instruction edits. A factory with [runner or hook requirements](02-runtime.md#runner-and-hook-requirements) cannot run either comparison. See the [comparison protocol](07-improvement.md#configuration-comparisons).

## Editor schemas

The local schemas in [`schemas/`](../../schemas) add the `x-herdr` controls to the pinned upstream schemas for factories, benchmark suites and benchmark tasks. The importer and editors use the same definitions. A key outside the profile, a missing `version` or an unregistered value is `unsupported`. Any other schema failure is `invalid`.

`factory schemas DIR` copies the verified upstream schemas, their license and the local schemas into `DIR/.schemas/open-factory-0.2.0/`. It adds this first line to `factory.yaml`, top-level YAML definitions under imports, runners, webhooks and settings, each benchmark suite and each task. Paths are relative to the annotated document.

```yaml
# yaml-language-server: $schema=.schemas/open-factory-0.2.0/sheep-factory.schema.json
```

Editors that use yaml-language-server, such as VS Code with the Red Hat YAML extension, Zed and Neovim, then complete fields and report schema errors offline. They do not check Markdown frontmatter, references between files or the delivery topology. Run `factory validate` for the complete check. The comment changes the file bytes, so the next import creates a new revision with the same settings. Rerunning the command replaces the bundle and the comments. [ADR 0029](../adr/0029-editor-schemas.md) records this decision.

## CFG-4 Editing a snapshot

Start from the selected immutable revision. Load the pinned YAML and Markdown files into the editor. Carry all other resources forward byte for byte. Each edit must identify an existing editable path, a Markdown prompt under `stages/`, a new worker definition or a new standalone skill as defined in CFG-5. Use each path once and enforce the import limits. Save after a pause in typing. Keep invalid files editable and retain unfinished Workflow input until it can be converted to file edits. See [ADR 0026](../adr/0026-inline-factory-editing.md). A missing reference, invalid graph, unsupported worker setting or invalid schema blocks activation.

```mermaid
flowchart LR
    Pinned[Verified snapshot] --> Copy[Private temporary tree]
    Edits[Draft edits] --> Copy
    Copy --> Resolve[Run the import resolver]
    Resolve -->|Invalid| Link[Show file, line and field]
    Resolve -->|Valid| Candidate[Resolved candidate]
    Candidate --> Review[Compare with active factory]
```

In editable `factory.yaml` views, type a key or value prefix or press Ctrl+Space to request suggestions. Missing required fields come first. Resolve worker names and prompt files from the draft, stage names from the current YAML, and model and reasoning choices from the local Codex catalog. Use ↑ and ↓ to select, Enter or Tab to insert, and Esc to dismiss. With no match, Enter and Tab keep their normal editing behavior. Insertion replaces only the current token in one undo step. Preserve indentation, comments and sections outside the current view. Suggestions never authorize or apply a change to a running workflow.

Before each save, the panel checks the selected file locally. It finds every schema problem in `factory.yaml` and in recognized YAML files and worker, automation and scorer frontmatter, or the first YAML syntax problem. The Source header counts the issues. The editor marks the affected rows and the scrollbar maps their locations. See [ADR 0037](../adr/0037-source-diagnostics.md). The local check runs when a file opens and 250 ms after the last edit. It never blocks private autosave. The saved resolve remains authoritative. See [ADR 0030](../adr/0030-local-schema-check.md).

Resolve all references within the private copy. Discard the copy on success or failure. Resolve inherited errors against the default setting when possible. If a broken reference names an unavailable prompt file, point to the declaration in the workflow. Reject edits to files that no longer belong to the discovered tree. Show removed references in the diff. Only the owner can activate a reviewed snapshot. See [ADR 0022](../adr/0022-factory-editor.md).

## CFG-5 Visual editing

Resolve the private draft before rendering settings. Apply changes to their source documents and resolve the complete result again. Keep unedited files byte-for-byte intact. Preserve surrounding YAML when replacing scalar values. Structural edits may normalize formatting. Keep inline prompts inline and preserve Markdown file references. Prompt files in other formats require a directory import. Preserve frontmatter when changing instructions or a rubric. Reject conflicting writes to one source.

- **Defaults** controls the factory name, harness, model, reasoning level, maximum attempts and shared skills.
- **Scope**, **Build** and **Review** edit the worker instructions, stage prompt, model, reasoning and skills. An omitted or null worker model inherits the factory model. An explicitly empty harness model uses the Codex environment default. **Use factory default** removes the model override. Reasoning can inherit, be explicitly unset or use `minimal`, `low`, `medium`, `high` or `xhigh`. Model shorthand clears inherited reasoning. Convert shorthand to harness fields when editing model settings.
- **Owner & scoring** edits the disposition prompt, shadow threshold and sampling percentage. A blank threshold disables shadow scoring. Expose the model, passing score and rubric when a task scorer exists. Keep mandatory checks and owner approval intact.

Use **+** to insert a read-only reporting stage between worker stages. Validate unique names and nonempty prompts. Removal reconnects the neighboring stages. Keep Scope, Build and Review. Only Scope requires the original foreman. Build requires an implementation worker and Review requires an independent reviewer. An added stage may use any local worker. The picker can create a worker under `workers/<name>/worker.md` and assign it in the same change. Reject path separators and case collisions. List every stage that shares the selected worker.

```mermaid
flowchart LR
    Scope --> Build --> Checks
    Checks --> Verify[Optional verification] --> Review
    Review --> Decision{Owner}
    Decision -->|Rework| Build
    Decision -->|Accept or discard| Done
    Foreman -. runs .-> Scope
    Foreman -. runs .-> Verify
```

See [ADR 0031](../adr/0031-workflow-stages.md) for execution and compatibility.

Create standalone skills at `skills/<name>/SKILL.md` or `workers/<worker>/skills/<name>/SKILL.md` for an existing worker. New names contain 1–64 lowercase letters, digits, dashes or underscores and start with a letter or digit. A local skill of the same name overrides a shared one. Removing the override restores the shared skill. A removal may target an existing standalone skill or worker definition. Require directory import for other resource types.

A worker may be unassigned. To delete a worker, keep the foreman, resolve every affected assignment against a compatible replacement and remove the worker's local skills in the same draft. Preserve shared skills and previous revisions. Reject a draft that leaves a dangling assignment or local resource. See [ADR 0033](../adr/0033-project-sidebar.md).

```mermaid
flowchart LR
    Pick[Select worker] --> Check{Assigned?}
    Check -->|Foreman| Keep[Keep required worker]
    Check -->|Yes| Replace[Choose a compatible replacement]
    Check -->|No| Confirm[Confirm file removals]
    Replace --> Confirm
    Confirm --> Validate[Resolve complete draft]
    Validate -->|Valid| Review[Review changes]
```

[ADR 0024](../adr/0024-visual-editor.md) · [Iteration 23](../plans/23-visual-editor.md)

## CFG-6 Model discovery and compatibility

Discover models from the trusted standalone Codex executable with `debug models --bundled`. Use an empty temporary home with the offline isolation policy. Limit the process to four seconds and 8 MiB of output. Exclude credentials, the project, the login profile and network access. Discard raw output and diagnostics. A missing binary, unsupported command, malformed response or empty list leaves model entry available.

```mermaid
flowchart TD
    Editor[Setup, Workflow or Source files review] --> Settings[Resolve worker model and reasoning independently]
    Settings --> Runtime{Explicit model ID?}
    Runtime -->|No| Default[Codex selects at runtime]
    Runtime -->|Yes| Known{Listed in bundled catalog?}
    Known -->|No| Unknown[Keep custom ID and show unchecked status]
    Known -->|Yes| Effort{Reasoning unset or listed?}
    Effort -->|No| Warn[Show affected stages and supported choices]
    Effort -->|Yes| Match[Report catalog match]
    Unknown --> Review[Owner reviews the configuration]
    Warn --> Review
    Match --> Review
    Default --> Review
```

Intersect listed reasoning levels with the adapter choices in CFG-5. Preserve an existing unsupported setting until the owner changes it. When a model has no reasoning metadata, show uncertainty for an explicit level. Check a configured Codex scorer by model ID. Skip the built-in `herdr-checks-v1` scorer. For an immediate delivery with a confirmed Core key, flag models explicitly marked incompatible with API use.

These checks are advisory. Never substitute another model or effort, claim account access, start inference or modify the candidate. The importer still enforces the adapter profile. See [ADR 0025](../adr/0025-model-discovery.md).
