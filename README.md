# Herdr Factory

Use **Projects** to switch checkouts, review daily schedules and see delivery counts. See the [operating guide](docs/operations.md) for generated experiments, launch agents and remote status over SSH. **Improve** supports [owner approval and undo](#approve-and-undo-a-local-change). Compare a proposed threshold on held-out production cases or test a builder instruction with [offline benchmarks](#compare-builder-behavior). An approved revision applies to future runs in this checkout. Earlier runs keep their original revision. Nothing is pushed or merged.

Read the [implementation guide](docs/README.md), [verification report](docs/plans/09-activate.md) or [native review screenshot](docs/images/05-review.png).

## Install the Desktop panel

Use a trusted local checkout on macOS with Node 24.12 or newer, Git, Herdr Desktop, Herdr Core and `sandbox-exec`. Make `herdr-app` and `hc` available on PATH. Run these commands from the factory repository.

```sh
npm ci
npm run panel:install
```

Open **Herdr Factory** in the Desktop command palette. You can also toggle the overlay with `herdr-app do mod.open '{"name":"herdr-factory"}'`. The installer uses `$HERDR_APP_HOME/mods/herdr-factory`, defaulting to `~/.config/herdr-app/mods/herdr-factory`. It records absolute Node and CLI paths. Rerun the installer after moving the checkout or changing Node. Existing layouts, toolbar controls and shortcuts stay in place.

### Try a patch without model credentials

In a local Herdr terminal, start from this repository and create a separate example checkout. The CLI and Desktop must use the same factory state directory. For the default configuration, leave `HERDR_FACTORY_HOME` unset in both processes.

```sh
project="$(mktemp -d)/reminders"
node src/cli.ts delivery demo "$project"
cd "$project"
```

1. Open **Herdr Factory**, check the project path and choose **Use this project**.
2. Choose **New run**, review the fixed **Reminders demo** and select **Start delivery**. Close the overlay at any point. A detached coordinator continues the work.
3. Reopen the same project. **Runs** shows ongoing work and the timeline. **Inbox** lists requests for inspection and owner decisions.
4. Select **Review patch**. Inspect the diff, the failed regression on the original code, the passing candidate suite and the review. Enter `Test offline replay`, select **Confirmed defect** for this example and choose **Request rework**.
5. Inspect the second patch and choose **Accept locally**. The retained branch appears in the detail view. The timeline keeps both decisions.
6. Open **Quality** and select **Demo**. The first patch earned a recommendation and you requested a correction. Select **False positives** to inspect the first diff and its checks.

Use **Refresh** or ⌘R to reconnect. Use ⌘[ to return to the list. Missing Core terminals leave the recorded evidence accessible. A space change requires a fresh project confirmation.

### Set up an unbound checkout

Open Herdr Factory in a local Git checkout with at least one commit. Confirm the path with **Use this project**. If this project has no saved revision, **Improve** opens with three choices.

- **Create factory** builds a starter for a Node project with self-contained tests. Check the name, Codex model, maximum attempts and shadow threshold, then select **Create and review**. Setup runs locally without calling a model.
- **Import existing factory** opens a folder picker. Choose the directory containing `factory.yaml`.
- **Try demo** lets you compare two synthetic review histories. You can return to setup without creating a factory or starting a delivery.

Creating or importing opens **Blueprint**. If you already saved a revision, the panel takes you there on project confirmation. Check the stages, model settings and source files, then select **Bind revision** to enable **New run**.

The starter's editable folder appears under **Source** in Blueprint. It lives under `$HERDR_FACTORY_HOME`, which defaults to `~/.local/state/herdr-factory/fixtures`. To preview edits, choose **Validate & import…** in Blueprint and select that folder again. Later imports leave the active revision intact.

The deterministic adapter is available only for the reminders example. For model runs, set up [Codex sign-in](#optional-codex-adapter) once for Factory. Specify the task type, acceptance case, file allowlist and per-stage time limit in **New run**.

### Remove the panel

Run `npm run panel:uninstall` from this repository. Updates and removal move the previous managed mod into the Desktop home's `backups` directory. The installer refuses to replace an unrelated mod. History, running coordinators, worktrees and accepted branches remain available from the CLI.

## Deliver a local patch

Use Node 24.12 or newer, macOS with `sandbox-exec`, Git and a running Herdr Core with `hc` on PATH. Run this from the factory repository in one shell. The demo creates a separate Git project, binds the [example factory](examples/reminders/factory.yaml) and uses deterministic workers. It needs no model credentials.

```sh
npm ci
cli="$PWD/src/cli.ts"
export HERDR_FACTORY_HOME="$(mktemp -d)"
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

Reinstall the panel after upgrading with `npm run panel:install`. **Quality** starts with production deliveries in the current project. Switch to **Demo** for deterministic runs. Filter by task type, revision prefix, evaluator and inclusive UTC dates. Select a metric count to open its contributing runs. A dash means the ratio has no denominator.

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

Set `HERDR_FACTORY_SCORING=off` in the launching environment to disable scoring independently. An imported Codex task scorer requires explicit opt-in with `HERDR_FACTORY_MODEL_SCORES=1` in the environment recording the final decision. This permits one additional model request containing the task, patch, checks and reviews. It can incur charges. The input and time limits are described in the [quality specification](docs/specs/06-quality.md).

### Investigate a threshold change

Open **Improve** and select **Try demo** before binding or **Show two synthetic replays** after binding. From the factory repository, the same examples run without a model, an imported factory or a database.

```sh
node src/cli.ts improve examples
```

Both histories start with nine recommendations and two defects at 8.8. At 9.1 the first catches both defects. The second holds two good changes and misses both defects. Neither history meets the illustrative 20-pair requirement.

For a real investigation, select **Confirmed defect** when appropriate and describe the issue consistently. Add an optional **Bug ID** in **New run** for differently worded variants of the same problem. A single false positive enables manual investigation. Ten distinct failures for one reason among the last 100 eligible tasks flag a recurring problem.

1. Inspect the supporting tasks, counterexamples and gaps in **Improve**. Choose **Draft exploratory** or explicitly adopt the example protocol. The proposal raises the pinned threshold by up to 0.3 and shows the one-line diff.
2. Let new production tasks reach owner review. Existing tasks are reserved for discovery. Choose **Compare held-out cases** to see changed recommendations, additional good holds, excluded cases and the complete decision table.
3. Recompare as evidence grows. The history preserves earlier reports. **Reject proposal** requires a reason and suppresses that suggestion until new supporting evidence arrives. An eligible replay can be [approved for future runs](#approve-and-undo-a-local-change).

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

Open **Improve** in that checkout to review per-task results. Use **Cancel benchmark** during a run or run `node "$cli" benchmark cancel record-policy` from another terminal in the same checkout with the same CLI path. Completed trials stay visible. List earlier experiments with `node "$cli" benchmark list`.

For your own project, see the [suite format](docs/specs/04-factory.md#offline-benchmark-suites). Import both factories. Use `benchmark run ID SUITE CANDIDATE [BASELINE]` with a new experiment ID, a suite directory name and full revision digests. The baseline defaults to the active revision. Passing both digests lets you compare two imports without binding either one. Inspect the [eligibility rules](docs/specs/07-improvement.md#iteration-08-benchmarks) before interpreting the result. No result switches the active revision.

### Approve and undo a local change

Run the [benchmark example](#compare-builder-behavior) in a fresh checkout to try this without model credentials. Use a benchmark recorded against the active revision in iteration 09 or later. Earlier experiments remain available as evidence and need a new run to pin the active generation.

1. Open **Improve**. For the example, select **Review change** under `record-policy`. For a shadow threshold, open the proposal and select its latest replay. Read the diff, cases, results, limits and rollback target. The example measures only its offline builder.
2. Choose **Approve for future runs** to activate that exact revision, or enter a reason and reject the proposal. If the base or evidence changed, refresh and compare again. Approval never edits your source factory, Git checkout or queued runs.
3. Check the active revision, generation and follow-up in **Improve**. Production reports count the first labeled candidate per logical task with the same task type and evaluator. The optional protocol field `observationWindow` sets the rolling sample size and defaults to `minPairs`. Alerts list affected tasks and never trigger an automatic change.
4. **Undo to …** restores the previous revision and increments the generation again. It remains available while follow-up is pending. If evidence is missing, restore the displayed revision before retrying.

The CLI uses the same decision receipts. In the benchmark example checkout, keep `$cli` from the walkthrough. The following commands save and display the exact evidence and request for inspection.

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

Use only a trusted local checkout with small, self-contained Node tests. Bind a reviewed factory in that checkout first. Desktop and the CLI automatically look for the standalone executable in `~/.local/bin/codex`, `~/.codex/packages/standalone/current/bin/codex`, `/opt/homebrew/bin/codex` and `/usr/local/bin/codex`. Use `HERDR_FACTORY_CODEX` only to select another absolute executable path. An invalid override disables discovery. The executable must live outside the target checkout and factory state directory.

**Sign in with ChatGPT** from the factory repository. Complete the device authorization in your own terminal. Keep the code private.

```sh
node src/cli.ts delivery login
node src/cli.ts delivery probe
```

When `factoryLogin` shows `signed-in`, retry **Start delivery**. The `workerCredential` field can still say `missing` because it checks only the Core API key. Factory uses a dedicated `codex-login` directory under its state directory. Your personal Codex login stays separate. If you set `HERDR_FACTORY_HOME`, use the same absolute path in Desktop and the terminal.

**API key users** can skip device sign-in when Herdr Core already has a nonempty `CODEX_API_KEY`. The probe reports `workerCredential` as `configured` in that case. The Core key takes precedence for new deliveries. Keep credentials out of task JSON, repository files and factory settings.

The probe reports the resolved executable in `codex` and checks isolation and startup in `supported`. It makes no model request and prints no secrets. If neither sign-in method is available, Factory stops before queueing work.

`--codex` sends task data, approved file contents, resolved instructions and review evidence to the configured model. It can incur API charges. The example below targets the untouched reminders checkout after closing the demo. It caps each subprocess at 90 seconds. The factory limits builder attempts. Neither limit is a spending cap.

```sh
node "$cli" delivery start retry-model --codex <<'JSON'
{
  "task": "Deduplicate saves after retrying a lost response.",
  "acceptance": "Saving the same request ID twice creates one reminder.",
  "files": ["reminders.mjs", "retry.test.mjs"],
  "seconds": 90
}
JSON
```

In **Allowed writes**, enter up to 24 exact file names separated by commas. Include a new regression test. For example, enter `reminders.mjs, retry.test.mjs` for the reminders project. A leading `./` and absolute paths inside the checkout are accepted. Directories, wildcards like `*.test.mjs`, hidden paths, links and `..` are rejected. The coordinator applies validated replacements in a detached worktree. Tests run without network access, child processes, dependencies outside the committed tree or writes to the checkout. The initial profile supports regular files only. See [trust boundaries](docs/adr/0005-trust.md) and [gate rules](docs/specs/05-delivery.md).

## Try the example factory

Use Node 24.12 or newer and run `npm ci` once. Validation and imports work offline after installation. The [example](examples/reminders/factory.yaml) defines a foreman, builder and reviewer. The builder overrides a shared retry skill.

Run this demo in a subshell to keep the example binding separate from your usual state directory.

```sh
(
  export HERDR_FACTORY_HOME="$(mktemp -d)"
  node src/cli.ts factory validate examples/reminders
  node src/cli.ts factory import examples/reminders --bind
  node src/cli.ts factory graph
  node src/cli.ts factory status
)
```

| Factory command | Behavior |
| --- | --- |
| `validate DIR` | Check the tree offline. Return the revision and resolved manifest, or the first diagnostic. Leave the store untouched. |
| `import DIR` | Save an immutable revision without changing the active one. Add `--bind` to select the initial revision. |
| `bind DIGEST` | Bind a previously imported revision to the current project. Repeating the same binding is safe. |
| `show [DIGEST]` | Read the saved manifest for the selected or active revision. |
| `graph [DIGEST]` | Print the resolved stages, prompt text, gates and ordered transitions. |
| `status` | Compare the latest import with the active revision and list stored revisions. |

Binding applies to the current checkout. The repository entry is metadata in this phase. Import never clones a repository or starts a worker. Keep credentials out of factory files. The private store retains the original bytes of imported resources. Edit the source and import again to compare revisions. Changing an existing binding is reserved for the owner approval workflow.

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

The CLI stores private job directories under `~/.local/state/herdr-factory/fixtures`. Set `HERDR_FACTORY_HOME` to choose a separate local state directory. Keep the same directory across invocations. Removing launch records loses duplicate protection. Use opaque request IDs because Core labels are visible.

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
HERDR_FACTORY_HOME="$work/copy" node src/cli.ts list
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
| `npm run check` | Prettier, ESLint and TypeScript. Use `npm run format` to apply formatting. |
| `npm run test:unit` | Focused tests beside the source modules. |
| `npm run test:integration` | Temporary repositories, SQLite, worker isolation and the Desktop controller. |
| `npm test` | Both offline groups. Use `node --test test/integration/delivery.test.ts` to run just one file. |
| `npm run verify` | Static checks followed by both offline groups. |
| `npm run test:live` | Local Herdr Core recovery, patch delivery, scoring with a stand-in and the panel bridge. |
| `npm run test:desktop` | Native rendering, installation and a review in a temporary Desktop window. |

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
