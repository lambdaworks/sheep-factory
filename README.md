# Sheep Factory

Sheep Factory runs bounded tasks in a local checkout. You review each patch and decide which factory changes apply to future runs. Nothing is pushed or merged.

| Where | What to do |
| --- | --- |
| **Work** | Open **Inbox** for patches, inspections and eligible factory changes. Open **Runs** for history or **Schedules** for UTC automations and local daily tasks. |
| **Factory** | Inspect the workflow, source files and revision history, follow approved changes and [undo an activation](#approve-and-undo-a-local-change). |
| **Improve** | Investigate suggestions, compare [offline experiments](#compare-builder-behavior) and inspect quality metrics. |

Use the checkout name in the sidebar to [switch projects](#switch-projects-and-use-the-keyboard) and inspect cached remote status. See the [operating guide](docs/operations.md) for generated experiments, launch agents and remote access over SSH.

See [what is supported](docs/compatibility.md) before using an existing Open Factory tree. Read the [implementation guide](docs/README.md), [verification report](docs/plans/09-activate.md) or [native Factory screenshot](docs/images/19-visual.png).

## Install the Desktop panel

See [Herdr Desktop releases](HERDR.md) for installing a versioned package and setting up a remote runner. The steps below install directly from a development checkout.

Use a trusted local checkout on macOS with Node 24.12 or newer, Git, Herdr Desktop, Herdr Core and `sandbox-exec`. Make `herdr-app` and `hc` available on PATH. Run these commands from the factory repository.

```sh
npm ci
npm run panel:install
```

Open **Sheep Factory** in the Desktop command palette. You can also toggle the overlay with `herdr-app do mod.open '{"name":"sheep-factory"}'`. The installer follows Herdr Desktop’s configuration directory. It uses `$HERDR_APP_HOME/mods/sheep-factory` when set, otherwise `$XDG_CONFIG_HOME/herdr-app/mods/sheep-factory` when set, or `~/.config/herdr-app/mods/sheep-factory` by default. It records absolute Node and CLI paths. Rerun the installer after moving the checkout or changing Node. Installation preserves Desktop layouts and global shortcuts. See [moving from the old default directory](HERDR.md#move-from-the-old-default-directory) if you previously installed with `XDG_CONFIG_HOME` set.

### Switch projects and use the keyboard

The panel follows the focused local Herdr terminal. It opens the enclosing Git checkout automatically, including when you work in a subdirectory. Press **⌘K** or select its name in the sidebar. Projects searches local paths, destination names, machines and SSH aliases. Type enough to narrow the results to one match and press **Enter**, or choose a row's **Open** or **View snapshot** button.

Under **Factory → Settings → Defaults**, turn on **Project counts on this Mac** to show delivery totals in the switcher and compare defect counts across local projects. This setting starts off for each project and stays out of `factory.yaml`.

Use the sidebar button to collapse navigation to icons. On narrow panels, the menu opens over the current page. Press **Esc** or click outside the drawer to close it. **New run** stays in the Inbox toolbar when the sidebar is hidden.

Selecting a local project opens it until the focused space, tab or folder changes. While the panel stays open, it remembers where you were in each checkout. Closing Projects preserves your draft. Switching checkouts clears drafts and unsent feedback.

Open **Machines** at the bottom of the sidebar to see local capacity. Choose an [enrolled destination](docs/operations.md#keep-a-remote-project-enrolled) and select **Link machine** to list it for this checkout. **View snapshot** shows cached run IDs, states and update times. Review and approve work on the machine that ran it. The panel automatically rereads the local cache. To contact the destination, run the `remote status` command shown in the snapshot from a local terminal.

Open **Factory → Settings → Defaults → Runners** to inspect runner definitions. **Workers → Execution** shows the selected worker’s runner, access and hook order. See [runner requirements and a sample write policy](docs/specs/02-runtime.md#runner-and-hook-requirements).

To distribute runs, [configure the project's checkout on each Herdr runner](docs/operations.md#configure-project-runners-in-desktop). In **New run**, select a runner or let Sheep Factory select one with the requested commit, factory revision and available capacity. **Work → Remote runs** shows the queue and opens reviews for destinations that granted management access.

Press **⌘/** for shortcuts. Use **⌥⌘1**, **⌥⌘2** and **⌥⌘3** for Work, Factory and Improve. **⇧⌘N** opens New run or setup. The panel updates automatically. **⌘R** checks immediately. **Esc** or **⌥⌘B** goes back one step.

### Try a patch without model credentials

In a local Herdr terminal, start from this repository and create a separate example checkout. The CLI and Desktop must use the same factory state directory. For the default configuration, leave `SHEEP_FACTORY_HOME` unset in both processes.

```sh
project="$(mktemp -d)/reminders"
node src/cli.ts delivery demo "$project"
cd "$project"
```

1. Open **Sheep Factory**. The project name in the sidebar should be **reminders**.
2. Open **New run**, choose **Reminders demo**, select **Start run**. Close the overlay at any point. A detached coordinator continues the work.
3. Reopen the same project. **Work → Inbox** shows deliveries in progress. A patch moves to **Needs you** when it is ready for review.
4. Select **Review patch**. Expand the new test with **Show** or open **Full diff**. In **Checks & review**, inspect the reproduced failure on the base commit, the passing candidate suite and the independent review.
5. Choose **Request rework** in the footer. Select **Confirmed defect**, enter `Test offline replay` and submit the request.
6. Inspect the second patch and choose **Accept locally**. The retained branch appears in the detail view. The timeline keeps both decisions.
7. Open **Improve → Quality** and select **Demo**. The first patch earned a recommendation and you requested a correction. Select **False positives** to inspect the first diff and its checks.

During a delivery, **View live** opens numbered progress. After acceptance, **Retained branch** shows where to find the local result. While writing feedback, open **Patch** or **Checks & review**, then choose **Return to feedback** to continue writing.

The timeline tracks the run from launch through the owner decision. A verified worker terminal can be opened there. **Timeline & details** contains the run ID, pinned revision, full digests and event history. **Decisions** shows completed attempts. Return to the current patch before deciding.

The panel retries automatically after a disconnect. Use Esc to close a feedback form or return to the list. Missing Core terminals leave the recorded evidence accessible.

### Set up an unbound checkout

Open Sheep Factory in a local Git checkout with at least one commit. If Sheep Factory finds a definition, select **Review** beside the one you want. It checks `.factory/factory.yaml`, the checkout’s own `factory.yaml` and tracked definitions in subfolders. Review leaves files, activation and schedules untouched. Otherwise setup opens **Basics**.

1. Check the factory name, Codex model and thinking level. Keep the default `.factory/` or choose an empty folder in this checkout. If **Import factory…** finds an empty folder, choose **Use this folder** to start there. **Advanced settings** controls attempts and the shadow threshold. **Import factory…** checks the folder and previews workers, prompt files and test commands. Returning to setup preserves your inputs.
2. Choose **Set up workflow** to save the starter or the previewed factory privately. Select a stage to edit its prompt, worker, model, thinking level and instructions. Worker changes affect every stage using that worker. **Back to basics** edits the same draft. Setup runs locally without calling a model.
3. Choose **Review setup**. For a new starter, check the destination and file list. **Create and use factory** writes the reviewed files and activates the factory. Git staging and commits are up to you. For an existing factory in this checkout, choose **Use this factory** if its files are unchanged. If you edited it during setup, review the diff and choose **Save & activate** to write those edits before the first run.

For an unsupported capability or unresolved import, select **Open source**. The workflow editor opens the affected file. Use **Switch file** to search the draft. Visual and review stay locked until the draft can run. Warnings allow setup to continue. Review the [compatibility matrix](docs/specs/04-factory.md#cfg-1-supported-profile) for execution limits. Unsupported resources stay in the snapshot and prevent binding.

A saved, unbound workflow reopens for editing. To find saved revisions or start again, use **Back to basics**.

Find the original folder under **Factory → History → Files & details** for the imported revision. Every active factory needs a folder in this checkout. External imports are read-only and cannot be bound. Later imports leave the save location and active revision intact.

If creation stops unexpectedly, reopen the panel. It keeps confirmed files and removes only unchanged files from an incomplete attempt. Review the destination before retrying.

The deterministic adapter is available only for the reminders example. For model runs, set up [Codex sign-in](#optional-codex-adapter) once for Factory. In [**New run**](docs/images/27-start-run.png), describe the change and how to check it.

Select **Start run**. The foreman identifies the relevant files after launch. Codex receives task details, project file names, selected file contents and review evidence. Model calls can incur charges. Review the resulting patch before accepting it. A documentation edit can be delivered without adding a test.

**Advanced settings** shows the task type, optional bug ID and stage limit. Expand **Launch details** to inspect the checkout, commit, checks and models. For recurring work, use [**Schedules → New schedule**](docs/operations.md#a-daily-task).

### Inspect a factory

Open **Factory → Workflow**. Select a stage to edit its prompt and expected output. Use the **Worker** field to change who runs it. Select the model or **Edit worker** to change settings for every stage using that worker. Select a skill to open the instructions that worker receives.

Choose **Edit routes** on a stage to add a condition, choose a destination or change the order. The first match wins. A single route with an empty condition always runs. Use **Source** to define nested scopes and change the structure of a branched workflow. A child returns its summary to the enclosing worker. Off-path stages remain editable. **Timeline & details** shows the recorded route, evidence and worker sessions. A missing match or repeated loop pauses delivery for inspection.

The original Scope → Build → Review example keeps its existing revision. Reimport an older extended workflow to enable session tracking. Run `node src/cli.ts delivery probe` to check `sessionSupport`. Codex can make additional calls to assess conditions and summarize children. In the reminders demo, every condition matches unless it begins with the word `Never`. This deterministic rule lets the fixture exercise route order.

In **Factory → Workers**, search by name, role or stage. Selecting a worker keeps its assignments intact. **Create worker** adds an unassigned worker. To remove one, open **… → Delete worker**. Choose a replacement for any assigned stages, then confirm which files to remove. The foreman is required.

Use **Next stage** to move an existing reporting stage or **+** between stages to preview a read-only step such as Verify. Select **Add stage** to update the draft or press Escape to cancel. **View source changes** shows the generated diff with **Undo** and **Edit file**. Each added stage makes another worker call and can add cost. Reports before Build help plan the patch. Reports after Build use the independent checks and reach Review. Rework repeats the steps after Build.

A **Worker override** replaces the shared skill for that worker. Choose **Decision** for acceptance requirements, rework routing and scoring rules.

Use **Source** in Workflow, Workers, Skills or Settings to edit the selected definition. For example, Workflow shows the blueprint and stage prompts. Settings shows defaults and scoring. Choose **… → Edit full factory source** to search all draft files. **Review changes** includes edits across every section.

In **Factory → History**, choose [**Files & details**](docs/images/19-files.png) beside a revision for its full hash, original import folder when available and all pinned files, including shared skills hidden by an override. **Inspect** previews a stored workflow without activating it. In the read-only **Source** view, use the revision and file selectors to inspect another snapshot or compare it with the active revision. **View active** returns to the current factory. Press **⌘K** for the checkout path.

### Author an automation

1. Open **Factory → Automations → New automation**. Name it and confirm its folder. Choose **Create draft**.
2. Select **Add trigger**. For a local script, choose **Custom event**, enter an event name such as `deployment.failed` and add any filters. For example, match `branch` to `main`. All filters must match. You can also define a UTC schedule or a provider event.
3. Choose a worker or blueprint stage. Leaving the worker at its default targets the foreman. Write the run prompt. **Source** shows the complete Markdown file with YAML autocomplete in the frontmatter.
4. Choose **Review changes**. Both save options write `automations/<folder>/automation.md` under the selected factory root. **Save & activate** also updates the active revision. Renaming the folder changes the automation’s identity.

To run a UTC schedule, choose **Foreman** or an [eligible read-only target](docs/operations.md#ordered-questions-and-report-targets), provide a prompt and activate the enabled file. Under **Work → Schedules**, choose **Review access**, check the upcoming times and select **Authorize on this Mac**. Automatic runs require the [local timer and Codex setup](docs/operations.md#repository-schedules). Use **Test trigger** to preview a [local custom event](docs/operations.md#local-custom-events). Review its permission and history under **Work → Runs**. External provider events remain unavailable.

### Change prompts and models

1. Open **Factory → Workers** and select **Builder**. Select the button showing the model and thinking level. Pick a model or choose **Custom model ID…**. **Use factory default** removes the model override.
2. Under **Thinking**, choose a level, use **Reset** to inherit the factory value or let **Codex default** decide at runtime. A blue dot marks a worker override. Hover over the button to see which settings differ. **Settings → Defaults** opens the factory settings. **Decision** edits the decision prompt, shadow scoring and an existing scorer.
3. Changes autosave privately and validate after a short pause. Wait for **Draft saved** before closing the panel. A private draft has no effect on deliveries.
4. Press **⌘S** or select **Review changes**. Check the destination and the file diff. **Save & activate** writes the files and uses them for future deliveries. **Save only** writes the files and keeps the active revision. To activate later, open **Factory → History → Review activation**. Git staging and commits are up to you.

Under **Skills**, use **+ Add shared skill** for instructions that apply across workers. In a worker, use **+ Add skill** or **Override** on a shared skill. Shared skills list the workers that inherit changes. Choose **Manage overrides** to inspect individual copies. To remove a saved override, open the override and choose **Use shared**.

### Check model compatibility

The picker lists models from your installed Codex CLI. Setup, **Settings → Defaults** and **Workers** offer model and thinking choices. The scorer offers model selection only. If a [warning](docs/images/model-thinking-warning.png) appears, choose a supported level, **Codex default** or a different model. The screenshots use a test catalog.

The panel shows warnings before activation and on **New run**. Custom IDs are allowed. If the list is unavailable, keep typing IDs manually. To inspect the local list, run `node src/cli.ts panel models | jq '.result'` from the checkout. Reopen the panel after upgrading Codex. Discovery runs offline and makes no paid requests. Only the provider can confirm account access.

### Edit the same draft as files

Switch between **Visual** and **Source** to edit settings or their source files. Both views save unfinished work. Correct any inline error before switching views or reviewing. Select a file error to jump to its line. **Revert section** restores only the visible part of `factory.yaml`. **Revert file** restores the entire selected file. **Discard** asks before removing the entire draft.

If another panel saves a different draft, **Draft conflict** shows your local changes. Go back to inspect or copy them. **Replace local edits with saved copy** drops local edits and opens the saved version.

| To change | Edit |
| --- | --- |
| Default model and reasoning | `workerDefaults.harness.model` and `workerDefaults.harness.reasoningLevel` in `factory.yaml` |
| One worker's instructions | The body of `workers/<name>/worker.md` |
| One worker's model or reasoning | The `harness` mapping in the YAML frontmatter of that worker's Markdown file |
| Stage prompts | `blueprint.stages.<stage>.prompt` in `factory.yaml` or the referenced file, such as `stages/implement.md` |
| Scoring instructions | `scorers/delivery/scorer.md` in the starter |

For example, to give only the builder more reasoning time, keep the rest of its frontmatter and add or update the following mapping inside the two `---` lines.

```yaml
harness:
  reasoningLevel: high
```

If a file changes outside Desktop, compare the original, the copy on disk and your draft. **Reload from disk** previews the file while keeping your draft. Use **Review as new file** to recreate a deleted file. Changing branches with identical factory files leaves a review valid. Run `node src/cli.ts factory status` in the checkout to see the active revision, draft paths and disk changes.

### Restore an earlier factory

Go to **Factory → History**, select **Review restore** beside a previously active revision and inspect the differences. Review the files the restore would replace and choose **Save & activate**. Each switch creates a new generation. Existing deliveries keep their original revisions. Schedules pinned to the old generation stop dispatching, including after a restore. See [daily schedules](docs/operations.md#a-daily-task).

### Remove the panel

Run `npm run panel:uninstall` from this repository. Updates and removal move the previous managed mod into the Desktop home's `backups` directory. The installer refuses to replace an unrelated mod. History, running coordinators, worktrees and accepted branches remain available from the CLI.

## Deliver a local patch

Use Node 24.12 or newer, macOS with `sandbox-exec`, Git and a running Herdr Core with `hc` on PATH. Run this from the factory repository in one shell. The demo creates a separate Git project, copies the [example factory](examples/reminders/factory.yaml) to its `.factory/` folder, binds that copy and uses deterministic workers. It needs no model credentials.

```sh
npm ci
cli="$PWD/src/cli.ts"
export SHEEP_FACTORY_HOME="$(mktemp -d)"
project="$(mktemp -d)/reminders"
node "$cli" delivery probe
node "$cli" delivery demo "$project"
cd "$project"
node "$cli" delivery start retry --demo
node "$cli" delivery show retry
```

At `await_owner`, inspect `candidate.diff`, `regression.log`, `check.log` and `review.findings`. The new test should fail on the original implementation and pass on the candidate. Piped output is compact JSON. For example, `node "$cli" delivery show retry | jq -r '.candidate.diff'` prints the patch.

Use the displayed `gate.gateId` in place of each placeholder. Rework opens a fresh gate. Inspect the new patch before accepting it.

```sh
node "$cli" delivery rework retry FIRST_GATE_ID "Cover replay after reconnecting offline"
node "$cli" delivery history retry
node "$cli" delivery accept retry SECOND_GATE_ID
git diff HEAD herdr/retry
node "$cli" delivery cleanup retry
```

Acceptance retains `herdr/retry` locally. Your checkout, index and remotes stay untouched. Cleanup removes only the clean private worktree. The branch and recorded evidence remain.

| Command after `delivery` | Use |
| --- | --- |
| `list`, `show ID`, `history ID` | Inspect this project's deliveries, latest snapshot or chronological events. |
| `resume ID` | Reconcile a pending job or finish an interrupted branch creation. Ambiguous launches pause for inspection. |
| `cancel ID` | Request cancellation during execution. The project remains reserved until Core confirms exit. |
| `discard ID GATE_ID "reason"` | Close a pending or exhausted gate without creating a branch. |
| `cleanup ID` | Remove the verified clean worktree of a closed delivery. |

### Inspect quality

Reinstall the panel after upgrading with `npm run panel:install`. **Improve → Quality** starts with production deliveries in the current project. Switch to **Demo** for deterministic runs. The [Quality overview](docs/images/33-quality.png) shows first pass, agreement and the number of false positives. Select **False positives** or **Agreement** to inspect the contributing patches. **All metrics and deliveries** shows trends, costs, coverage gaps and links to each numerator and denominator. Choose **Last 30 days** for an inclusive UTC window or open **Filters** to set task type, revision prefix, evaluator and dates. A dash means the ratio has no denominator.

Use the CLI from the target checkout. Replace the example IDs with IDs from `delivery list`. The commands below use the absolute CLI path saved in `$cli` above.

```sh
node "$cli" quality report
node "$cli" quality report --cohort=demo --evaluator=checks-v1 --from=2026-01-01
node "$cli" quality show retry
```

Classify rework or discard as `defect`, `scope` or `other` after the reason. Only a confirmed defect counts against a recommendation. The examples below are independent owner actions. A linked retry starts a new delivery using the same task and may incur model charges. Corrections preserve the original decision. Cost is the total USD amount for one attempt, including its checks and scoring when billed.

```sh
node "$cli" delivery rework retry GATE_ID "Saving twice loses a row" defect
node "$cli" delivery retry failed-run replacement-run
node "$cli" quality correct accepted-run "Reverted after a regression"
node "$cli" quality cost accepted-run 1 0.37
```

The [shadow evaluator](docs/specs/06-quality.md) runs locally when the pinned revision sets `x-herdr.shadowThreshold`. The [example task scorer](examples/reminders/scorers/delivery/scorer.md) also runs locally. Older imports keep their original files. Run the demo in a fresh checkout to try the new example.

Set `SHEEP_FACTORY_SCORING=off` in the launching environment to disable scoring independently. Imported Codex scorers require explicit opt-in with `SHEEP_FACTORY_MODEL_SCORES=1` in the environment recording the final decision. This permits one additional model request for the task and one for each stage result a scorer targets. A task request contains the task, patch, checks and reviews. A stage or worker request contains the task, that output and check facts. It can incur charges. The input and time limits are described in the [quality specification](docs/specs/06-quality.md).

### Investigate a threshold change

After binding, open **Improve** and select **Show two synthetic replays**. From the factory repository, the same examples run without a model, an imported factory or a database.

```sh
node src/cli.ts improve examples
```

Both histories start with nine recommendations and two defects at 8.8. At 9.1 the first catches both defects. The second holds two good changes and misses both defects. Neither history meets the illustrative 20-pair requirement.

For a real investigation, select **Confirmed defect** when appropriate and describe the issue consistently. Add an optional **Bug ID** in **New run** for differently worded variants of the same problem. A single false positive enables manual investigation. Ten distinct failures for one reason among the last 100 eligible tasks flag a recurring problem.

1. Open **Improve → Suggestions** and choose **Investigate** to preview the threshold change, supporting tasks, counterexamples and gaps. Choose **Draft exploratory** or explicitly adopt the example protocol. The proposal raises the pinned threshold by up to 0.3 and shows the one-line diff.
2. Let new production tasks reach owner review. Existing tasks are reserved for discovery. Choose **Compare held-out cases** to see changed recommendations, additional good holds, excluded cases and the complete decision table.
3. Recompare as evidence grows. The history preserves earlier reports. Choose **Reject**, enter a reason and confirm **Reject change** to suppress that suggestion until new supporting evidence arrives. An eligible replay can be [approved for future runs](#approve-and-undo-a-local-change).

For the CLI, use the target checkout and the absolute CLI path saved in `$cli`. Use `patternId` from the list and the draft's `digest` in place of the placeholders.

```sh
node "$cli" improve list
node "$cli" improve draft PATTERN_ID --illustrative
node "$cli" improve compare PROPOSAL_ID
node "$cli" improve show PROPOSAL_ID
node "$cli" improve reject PROPOSAL_ID "Too many correct changes held"
```

Omit the draft flag for exploratory replay. To supply a [project protocol](docs/specs/07-improvement.md#iteration-07-protocol), use `improve draft PATTERN_ID --protocol < protocol.json` instead. The protocol stays fixed for that draft.

### Compare builder behavior

Run this from the factory repository on macOS. The demo creates a fresh checkout and two example factories. It uses a deterministic offline Node builder. No credentials or running Herdr session are needed.

```sh
cli="$PWD/src/cli.ts"
project="$(mktemp -d)/records"
node "$cli" benchmark demo "$project"
cd "$project"
node "$cli" factory import baseline --bind
candidate=$(node "$cli" factory import candidate | jq -r .revision)
node "$cli" benchmark run record-policy records "$candidate" | jq .report
node "$cli" benchmark show record-policy | jq '{plan, trials}'
```

The candidate adds one instruction to `workers/builder/skills/retry/SKILL.md`. Two tasks exercise lost replies and overlapping address books. Both versions run twice per task, with the starting order reversed for the second repeat. Expect two wins, no check regressions and zero model cost. This measures the fixture builder. It provides no estimate of live Codex performance.

Open **Improve → Experiments** in that checkout and select the experiment to [review paired results](docs/images/33-change.png). Use **Cancel benchmark** during a run or run `node "$cli" benchmark cancel record-policy` from another terminal in the same checkout with the same CLI path. Completed trials stay visible. List earlier experiments with `node "$cli" benchmark list`.

For your own project, see the [suite format](docs/specs/04-factory.md#offline-benchmark-suites). Import both factories. Use `benchmark run ID SUITE CANDIDATE [BASELINE]` with a new experiment ID, a suite directory name and full revision digests. The baseline defaults to the active revision. Passing both digests lets you compare two imports without binding either one. Inspect the [eligibility rules](docs/specs/07-improvement.md#iteration-08-benchmarks) before interpreting the result. No result switches the active revision.

A suite can also compare [two named builder configurations](docs/specs/04-factory.md#named-configurations). Run `benchmark plan SUITE` to see the expected trials and limits, then `benchmark compare ID SUITE` to start. The offline builder makes no model requests.

### Approve and undo a local change

Run the [benchmark example](#compare-builder-behavior) in a fresh checkout to try this without model credentials. Use a benchmark recorded against the active revision in iteration 09 or later. Earlier experiments remain available as evidence and need a new run to pin the active generation.

1. Open **Work → Inbox** and select **Review change** for the eligible comparison. The same comparison appears in [Improve → Suggestions](docs/images/33-suggestions.png) and **Improve → Experiments**. Read the diff, cases, results, limits and rollback target. The example measures only its offline builder.
2. Choose **Review improvement** and inspect the repository changes. **Save & activate** approves the exact revision for future runs. With **Save only**, return to **History → Review approval** to finish. To decline, choose **Reject**, enter a reason and confirm **Reject change**. Refresh and compare again if the base or evidence changed. Queued runs keep their original revisions.
3. Approval opens **Activation follow-up**. Return through **Improve → Suggestions → Decided** for the owner decision and production outcomes. **View quality** opens the approved revision. Use **Factory → History** to inspect the active generation and undo target. Production reports count the first labeled candidate per logical task with the same task type and evaluator. The optional protocol field `observationWindow` sets the rolling sample size and defaults to `minPairs`. Alerts list affected tasks and never trigger an automatic change.
4. Choose **Undo** on the current activation or **Undo to …** in History. This restores the previous revision and increments the generation again. It remains available while follow-up is pending. If evidence is missing, restore the displayed revision before retrying.

CLI approval and undo write the reviewed revision into the bound folder before switching. They stop if the files differ from both revisions or a Desktop decision is pending. Git staging stays unchanged. In the benchmark example checkout, keep `$cli` from the walkthrough. The following commands save and display the exact evidence and request for inspection.

```sh
review="$(mktemp -d)"
node "$cli" improve list > "$review/review.json"
jq '.benchmarks[] | select(.id == "record-policy")' "$review/review.json"
jq -e '.benchmarks[] | select(.id == "record-policy") | .approval' "$review/review.json" > "$review/approve.json"
```

For a threshold proposal select `.proposals[]` by `.draft.digest` instead. A null approval means no approval is available. To approve the inspected change, submit the saved request and read its history.

```sh
node "$cli" json < "$review/approve.json"
node "$cli" improve history | tee "$review/history.json" | jq .
```

To undo the activation shown in that history, use its saved undo request.

```sh
jq -e '.undo' "$review/history.json" > "$review/undo.json" && node "$cli" json < "$review/undo.json"
node "$cli" factory status
```

Retrying an identical request returns its original receipt, even after undo. A new decision against an obsolete generation fails. See the [activation contract](docs/specs/08-revisions.md) and [decision record](docs/adr/0009-activation.md).

### Optional Codex adapter

Use only a trusted local checkout with small, self-contained Node tests. Bind a reviewed factory in that checkout first. Desktop and the CLI automatically look for the standalone executable in `~/.local/bin/codex`, `~/.codex/packages/standalone/current/bin/codex`, `/opt/homebrew/bin/codex` and `/usr/local/bin/codex`. Use `SHEEP_FACTORY_CODEX` only to select another absolute executable path. An invalid override disables discovery. The executable must live outside the target checkout and factory state directory.

**Sign in with ChatGPT** from the factory repository. Complete the device authorization in your own terminal. Keep the code private.

```sh
node src/cli.ts delivery login
node src/cli.ts delivery probe
```

When `factoryLogin` shows `signed-in`, retry **Start run**. The `workerCredential` field can still say `missing` because it checks only the Core API key. Factory uses a dedicated `codex-login` directory under its state directory. Your personal Codex login stays separate. If you set `SHEEP_FACTORY_HOME`, use the same absolute path in Desktop and the terminal.

**API key users** can skip device sign-in when Herdr Core already has a nonempty `CODEX_API_KEY`. The probe reports `workerCredential` as `configured` in that case. The Core key takes precedence for new deliveries. Keep credentials out of task JSON, repository files and factory settings.

The probe reports the resolved executable in `codex` and checks isolation and startup in `supported`. It makes no model request and prints no secrets. If neither sign-in method is available, Factory stops before queueing work.

`--codex` sends task data, project file names, selected file contents, resolved instructions and review evidence to the configured model. It can incur API charges. The example below targets the untouched reminders checkout after closing the demo. It caps each subprocess at 90 seconds. The factory limits builder attempts. Neither limit is a spending cap.

```sh
node "$cli" delivery start retry-model --codex <<'JSON'
{
  "task": "Deduplicate saves after retrying a lost response.",
  "acceptance": "Saving the same request ID twice creates one reminder.",
  "seconds": 90
}
JSON
```

Omit the old `files` field from launch and schedule requests. The foreman selects relevant paths from the pinned commit and can name new files. The coordinator applies validated replacements in a detached worktree. Tests run without network access, child processes, dependencies outside the committed tree or writes to the checkout. The initial profile supports regular files only. See [trust boundaries](docs/adr/0005-trust.md) and [gate rules](docs/specs/05-delivery.md).

## Try the example factory

Use Node 24.12 or newer and run `npm ci` once. Validation and imports work offline after installation. The [example](examples/reminders/factory.yaml) defines a foreman, builder and reviewer. The builder overrides a shared retry skill.

Run this demo in a subshell to keep the example binding separate from your usual state directory.

```sh
(
  export SHEEP_FACTORY_HOME="$(mktemp -d)"
  node src/cli.ts factory validate examples/reminders
  node src/cli.ts factory import examples/reminders --bind
  node src/cli.ts factory graph
  node src/cli.ts factory status
)
```

### Shared Git components

Open **Factory → Settings → Imports → Add import**. Enter an alias such as `tools` and an import declaration like this one.

```yaml
source: acme/components@main
path: library
workers: {include: [builder]}
automations: {include: [nightly]}
```

For an existing declaration, edit the file on disk and use **Check for updates** to resolve the new selection. Choose a trusted local checkout or bare mirror for the source. Sheep Factory reads committed files only. Review the pin and the effective definitions before activation. **Check for updates** repeats this process against the bound factory folder. Running work stays on its original revision.

For a factory declaring `codeForges: [github]` and containing `imports/tools.yaml`, the equivalent commands use the following mapping. Repeat `--source` for each distinct repository. Use `--bind` only for initial setup.

```sh
source_dir="$HOME/Projects/components"
node src/cli.ts factory validate .factory --source "github:acme/components=$source_dir"
node src/cli.ts factory import .factory --source "github:acme/components=$source_dir" --bind
node src/cli.ts factory refresh --source "github:acme/components=$source_dir"
```

Review the stored candidate in **Factory → History**. The owner maintains the local Git source. Sheep Factory never fetches from a forge. See [supported imports and overrides](docs/specs/04-factory.md#shared-components).

### Factory commands

| Factory command | Behavior |
| --- | --- |
| `validate DIR` | Check the tree offline. Read `valid`, `executable` and `diagnostics` separately. Invalid or unresolved trees exit with 1. A valid tree that needs another adapter exits with 0 and `executable: false`. Leave the store untouched. |
| `schemas DIR` | Write the schema bundle to `DIR/.schemas/` and add a schema comment to supported factory, import, runner, webhook, settings and benchmark YAML files so editors can complete and check fields. See [editor schemas](docs/specs/04-factory.md#editor-schemas). |
| `import DIR` | Save a valid tree, including a source-only snapshot. Use `--bind` for an executable initial revision in this checkout. |
| `refresh --source ID=PATH` | Store a candidate from the bound folder and show the review diff. Keep the active revision unchanged. |
| `bind DIGEST` | Bind an imported project folder after verifying its files still match the revision. Repeating the same binding is safe. |
| `show [DIGEST]` | Read the saved manifest for the selected or active revision. |
| `graph [DIGEST]` | Print the resolved stages, prompt text, gates and ordered transitions. |
| `status` | Show the active revision, private draft paths, repository changes, latest import and stored revisions. |

Binding applies to the current checkout. The repository entry is metadata in this phase. Import never clones a repository or starts a worker. Keep credentials out of factory files. The private store retains the original bytes of imported resources. Use History to review changes on disk. Changing an existing binding is reserved for the owner approval workflow.

## Try recovery

Use Node 24.12 or newer on macOS with a running Herdr Core and `hc` on PATH. Run these commands in the same checkout.

```sh
node src/cli.ts capabilities
id="demo-$(uuidgen)"
node src/cli.ts start "$id" --lose-reply
node src/cli.ts wait "$id"
node src/cli.ts start "$id"
```

The first command reports the installed CLI version and supported flags. The first start discards the launch response. A new process finds the job by execution label and waits up to five seconds for a three-second fixture. The second start returns the same execution ID, terminal address and SHA-256 digest after completion.

| Command | Behavior |
| --- | --- |
| `recover ID` | Inspect the current state once without waiting |
| `wait ID` | Wait once and read the terminal again |
| `attach ID` | Observe the verified live terminal in a TTY |
| `cancel ID` | Stop the verified live fixture and check for exit |

Read the JSON `state` field. For `pending`, wait before another lookup. For `blocked`, inspect the terminal. For `needs_inspection`, check Core and the recorded directory before reconciling again. A missing terminal after dispatch never triggers an automatic retry. Failed and ambiguous outcomes exit with code 1.

The CLI stores private job directories under `~/.local/state/sheep-factory/fixtures`. Set `SHEEP_FACTORY_HOME` to choose a separate local state directory. Keep the same directory across invocations. Removing launch records loses duplicate protection. Use opaque request IDs because Core labels are visible.

## Inspect persisted runs

The CLI formats output for interactive terminals and prints compact JSON when piped. Use the same repository and state directory for each command.

```sh
node src/cli.ts list
node src/cli.ts show "$id"
node src/cli.ts history "$id"
node src/cli.ts validate "$id"
```

The first lookup through `start` or `recover` imports an old file claim as already dispatched. The CLI never relaunches a claimed run, even after a lost reply or expired lease. The store scopes IDs to the machine and canonical checkout. An ID can contain up to 64 letters, digits, underscores or dashes.

## Submit through the JSON interface

Send one version 1 request on stdin. The response contains `ok`, `requestId` and either `result` or `error`. A create request queues the fixture and starts a detached observer. The receipt describes the queued state. Use `show` to read current progress.

```sh
run="fixture-$(uuidgen)"
node src/cli.ts json <<EOF
{"version":1,"command":"create","requestId":"submit-$run","runId":"$run","expectedVersion":0}
EOF
node src/cli.ts json <<EOF
{"version":1,"command":"show","requestId":"read-$run","runId":"$run"}
EOF
```

| Command | Additional fields |
| --- | --- |
| `list` | None |
| `show`, `history`, `validate` | `runId` |
| `create` | `runId` and `expectedVersion` of zero |
| `reconcile`, `cancel` | `runId` and the latest `expectedVersion` from `show` |

An optional `projectId` must match the current project. Reuse a mutation request ID only to repeat the same command. A conflicting payload fails. A stale command needs a fresh read and a new request ID. The observer makes up to ten attempts with backoff. Use `reconcile` if the observer stops while a run is pending.

## Back up and inspect a copy

```sh
work=$(mktemp -d)
node src/cli.ts backup "$work/backup"
node src/cli.ts restore "$work/backup" "$work/copy"
SHEEP_FACTORY_HOME="$work/copy" node src/cli.ts list
```

Backup covers the machine database and all referenced objects. Restore verifies checksums and requires a new directory. It preserves original terminal identities and working paths. Use a restored copy for inspection. Running terminals and their working directories stay on the source machine. A queued fixture bound to another state directory cannot launch from the copy.

Use `node src/cli.ts rebuild` to reconstruct the current project's read models from events when its leases are inactive. This operation never calls Core. Preview unreferenced objects with `node src/cli.ts cleanup`. The `--apply` flag rechecks references under the database lock and deletes only orphaned objects and abandoned temporary files. It leaves job directories and referenced evidence intact.

## Verify

Use Node 24.12 or newer. The development version is pinned in [.nvmrc](.nvmrc).
From the Factory repository run the following commands.

```sh
npm ci
npm run doctor
npm run verify
```

| Command | Coverage |
| --- | --- |
| `npm run check` | Prettier, documentation, ESLint and TypeScript. Use `npm run format` to apply formatting. |
| `npm run test:unit` | Focused tests beside the source modules. |
| `npm run test:integration` | Temporary repositories, SQLite, worker isolation and the Desktop controller. |
| `npm test` | Both offline groups. Use `node --test test/integration/delivery.test.ts` to run just one file. |
| `npm run verify` | Static checks followed by both offline groups. |
| `npm run test:live` | Local Herdr Core recovery, patch delivery, scoring with a stand-in and the panel bridge. |
| `npm run test:desktop` | Native rendering, installation and a review in a temporary Desktop window. Work, Factory, Automations, Improve, Machines and navigation screenshots stay in separate folders under `artifacts/screenshots/`. |
| `npm run test:visual` | Capture [the responsive screen matrix](docs/plans/35-visual-verification.md) in private Desktop windows on macOS. Pass one or more sizes to limit the run, for example `npm run test:visual -- 388x700 820x700`. |
| `npm run test:screenshots` | Capture setup, workflow editing and YAML in a private Herdr window. Run from a graphical macOS session. PNGs named for the screens in `docs/design.pen` stay in a new `artifacts/screenshots/workflow-*` folder. |

The full offline suite needs macOS, Git, Command Line Tools and access to the
macOS sandbox. It uses synthetic work and local
stand-ins. The live suites use real Core jobs. The Desktop tests use an isolated
home and require a graphical session. Run the two live suites separately.

The [provider TLS probe](test/live/provider-live.ts) contacts an external host.
The [SSH exercise](docs/operations.md#remote-verification) requires a second Mac.
The [Codex exercise](test/live/codex-live.ts) uses real credentials and can incur
charges. These three checks require explicit selection.

## Design

- [Product and panel](docs/specs/01-product.md) describes the owner workflow.
- [Factory configuration](docs/specs/04-factory.md) maps the design to [Open Factory Spec](https://github.com/warpdotdev/open-factory-spec) and includes the proposed blueprint.
- [Delivery](docs/specs/05-delivery.md) covers worktrees, checks, review and local acceptance.
- [Proposals and replay](docs/specs/07-improvement.md) explains how to evaluate a change.
- [Activation and rollback](docs/specs/08-revisions.md) defines what approval changes.

See the [task map](AGENTS.md) for focused tests, the [architecture guide](docs/architecture.md)
for request handling and the [implementation guide](docs/README.md) for plans,
specifications and decisions.

## License

Sheep Factory is licensed under [Apache-2.0](LICENSE). [Third-party notices](THIRD-PARTY-NOTICES) cover the bundled dependencies and schemas.
