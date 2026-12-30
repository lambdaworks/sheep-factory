# Operating Sheep Factory

From the Factory repository set `cli="$PWD/src/cli.ts"`. Keep that shell open and switch to the target checkout before running commands. Use one absolute `SHEEP_FACTORY_HOME` for Desktop, Core and the CLI on this machine. The CLI keeps compiled code in its `compile-cache` folder to start faster. Delete that folder at any time. Backups never include it.

## Projects

The panel follows the focused local checkout. Select its name in the header to open another project by full path. A change of space, tab or focused folder returns to the current Herdr context. By default 2 runs of a project and 4 runs on this Mac work at once. Only working runs count. A run waiting for your review or answer takes no slot. Starting a run while either limit is reached puts it in the project queue. **Work → Runs** lists queued runs with their place in line and **Cancel**. They start in order on their own. Change both limits in **Machines** under **Parallel runs**, or from the CLI. Each accepts 1–32 or `unlimited`. Neither is written to `factory.yaml`.

```sh
node "$cli" projects list
node "$cli" projects activity on
node "$cli" projects counts on
node "$cli" projects parallel 2
node "$cli" projects limit 4
```

A schedule or event automation doesn't start a new run while its previous run is queued or working. Remote runners keep refusing a start while they have an unfinished run, and the controller places the run elsewhere or waits.

Herdr badges and notifications start on for new projects. Notifications include task titles. Use `projects activity off` to hide both for the current project. Existing projects keep their previous alert setting after upgrading.

Counts start private. In each participating project, open **Factory → Settings → Defaults** and turn on **Project counts on this Mac**. The switcher shows delivery totals and how many need attention. A shared category needs ten distinct defects in each of at least two participating projects. Open an affected project to investigate. Use `projects counts off` to leave the summary.

Before moving a checkout, finish active work, clean the delivery worktrees and unload its launch agent. Open the moved checkout and select **Project switcher → Rebind history to this checkout** before importing anything. The CLI equivalent is `node "$cli" projects rebind OLD_PROJECT_ID`. A move must preserve the Git marker on the same volume. Review paused schedules, regenerate the launch agent and renew remote grants afterward.

## Ordered questions and report targets

Under **Factory → Workflow**, select a stage, open **Add gate** and enter a name, prompt and expected answer. Use **Move up** and **Move down** to order questions. With **Edit routes**, use a condition such as `Gate "Approach" = "Investigate"`. Review and activate the draft. In **Work → Inbox**, select **Answer gate**. A restart returns to the current question. Use **Timeline & details** to inspect answers and skips.

Under **New run**, leave Foreman selected for delivery or choose a read-only worker or stage. For a stage, select a locally accepted run. Check the source and revision under **Review start**. A completed report appears in Runs.

For stage automations choose the source run in **Review access**. When using the CLI, append the source run ID after the review token on `event authorize` or `schedule authorize`. Pause and authorize again to change the source.

## Local custom events

1. Open **Factory → Automations**, choose **Custom event** and enter the exact name, for example `deployment.failed`. Each filter compares one top-level JSON field. A string such as `"2"` differs from the number `2`. Use Source for typed values. Leave filters empty to accept any object for that name.
2. Choose **Test trigger** and edit the sample. **Preview matches** checks the draft trigger and other active automations on this checkout. No sample is saved, delivery ID reserved or worker started. **Copy command** gives you a shell example for the active revision.
3. For real delivery, enable the automation, choose Foreman or an eligible report target without run overrides, supply a prompt, and save and activate. Open **Work → Runs → Event deliveries → Review access**. Check the folder, generation, filters, prompt and task budget before choosing **Authorize on this Mac**. A matched event can incur Codex charges.
4. From the target checkout, use the CLI path set at the [top of this guide](#operating-sheep-factory). Preview first.

```sh
printf '%s\n' '{"environment":"production","service":"reminders"}' |
  node "$cli" event emit deployment.failed --id deploy-1842 --dry-run
```

Remove `--dry-run` to deliver. Send a UTF-8 JSON object of at most 64 KiB on stdin. Use a unique ID of 1–64 letters, digits, dashes or underscores for each project occurrence and reuse it only for retries. A retry returns the original results even if authorization or the payload changed. A rejection exits with status 1. An empty results list means no match. Payloads stay out of history and worker prompts.

**History** shows the 50 latest attempts per trigger. Open the corresponding run for a dispatched event or its duplicate. **Pause delivery** revokes access and rejects pending events. Existing runs continue. A new generation or checkout requires separate approval.

For CLI management, read the trigger `id` and `review` from `event list` and inspect the corresponding spec. Use `event tick` when a delivery slot becomes free. The optional [checkout timer](#a-daily-task) also checks pending events.

```sh
node "$cli" event list
node "$cli" event authorize "$id" "$review"
node "$cli" event history "$id"
node "$cli" event tick
node "$cli" event pause "$id" "$review"
```

## Watch a run in Herdr panes

While Herdr Desktop is open, every active local run gets its own space on its worktree. The Spaces list shows it under the project's space, like a Herdr worktree, marked detached. Sheep Factory opens it in the background, so focus stays where it is. **Show run in Herdr** on the run page selects it. The first pane lists the steps and shows when the run needs a decision. Every other pane shows one step and its result. The panes only read the run, so closing one never stops it. Answer gates and review the patch in the panel or the CLI. Don't edit files in the worktree or use **Remove worktree** on it: changes there make the run stop for inspection and keep the worktree after the run ends.

The space closes when the worktree is removed. Accepting or discarding a patch removes a clean worktree automatically, and so does the end of a report-only run. A failed or canceled run keeps its worktree and space until you dismiss it in **Work → Runs**. A worktree with changes is kept and its first pane says where it is. Remove it with `node "$cli" delivery cleanup "$run"` after you have saved what you need. If you add your own terminals to a run space, only the viewer panes close.

To open the viewer for a run by hand, for example a run on a machine without Desktop:

```sh
herdr-app do tab.new --name run --folder "$PWD" --argv "[\"node\",\"$factory/src/panel/run-panes.ts\",\"--run\",\"$run\",\"--project\",\"$PWD\"]"
```

Set `factory` to the Sheep Factory folder and `run` to the run ID. If the run uses another state directory, add `--home` and its path.

## MCP servers

Add a server on **Factory → Workers → worker → Execution → Add MCP server**. The list shows the servers set up in the harnesses on this Mac: Codex, Claude Code, Claude Desktop, Cursor, Gemini CLI, opencode, Zed, VS Code and Windsurf. Choose one, or **Custom MCP server…** for a command or URL. Factory checks the server, lists its tools and leaves tools that change things unticked. **Add to worker.md** writes the entry and its `x-herdr-tools` list into the draft. Secret values stay in the private store on this Mac and only their names go into the file. Save the factory as usual.

Each machine approves a server for this project before a run can use it. The approval covers that exact entry: changing the command, arguments, environment, URL, headers or tools needs a new approval. On the Execution tab each server lists This Mac and every linked machine with its state: Ready, Needs approval, Needs token, Needs sign-in or Not installed. Approve, add a token or sign in from that row. A linked machine needs the manage grant. Sign-in runs in the browser on this Mac and sends the result to the other machine over the bridge.

The same steps work from the command line:

```sh
node src/cli.ts factory mcp list
node src/cli.ts factory mcp harnesses
node src/cli.ts factory mcp approve pencil
printf %s "$TOKEN" | node src/cli.ts factory mcp token railway RAILWAY_TOKEN
node src/cli.ts factory mcp sign-in linear
node src/cli.ts factory mcp check pencil
node src/cli.ts factory mcp revoke pencil
node src/cli.ts factory mcp forget linear
```

`token` reads the value from standard input so it never appears in the process list or shell history. A desktop app server such as Pencil must be installed and running on each machine that runs the stage.

## GitHub webhooks

A verified GitHub event can start an authorized automation. Sheep Factory does not listen on the network or fetch events. You, or a [relay you set up](webhook-relay.md), pass each request to the CLI. That page has a prompt for building one with an agent in Herdr.

1. Add `webhooks/github.yaml` to the factory folder.

```yaml
authMode: signature
signatureScheme: github
secretName: GITHUB_WEBHOOK
```

2. Add a trigger with `provider: github` to an automation. Use `push`, or `pull_request_` or `issues_` followed by a GitHub action, such as `pull_request_opened` or `issues_labeled`. Then save and activate.

| Event | Filters |
| --- | --- |
| `pull_request_*` | `repository`, `sender`, `action`, `number`, `author`, `label`, `base`, `head`, `draft`, `merged` |
| `issues_*` | `repository`, `sender`, `action`, `number`, `author`, `label` |
| `push` | `repository`, `sender`, `ref`, `branch` |

Filters compare exact values. Set `repository` to `owner/name` when the webhook covers more than one repository.

3. Save the webhook secret from a file or password manager. It must be 16 to 4096 bytes. It is stored in a file only you can read and is not included in backups.

```sh
node "$cli" webhook secret GITHUB_WEBHOOK < secret.txt
node "$cli" webhook list
```

4. Open **Work → Runs → Event deliveries → Review access** and authorize the trigger, as for a custom event.
5. Set the content type of the GitHub webhook to `application/json`. Pass each request as JSON with all its headers and the exact body in base64. See the [relay contract](webhook-relay.md#contract). Preview first.

```sh
node "$cli" webhook receive github --dry-run < request.json
```

`request.json` has the form `{"headers": {"X-GitHub-Event": "push"}, "body": "<base64>"}`. The body limit is 1 MiB. A redelivered body returns the original result and never starts a second run. Pings and events outside the table are verified and ignored. Payloads stay out of history and worker prompts.

Run `webhook forget GITHUB_WEBHOOK` to delete the secret. Save it again after moving to another Mac or restoring a backup.

## Repository schedules

Choose **Factory → Automations**, add a schedule and a run prompt, choose **Foreman** or a read-only report target and choose **Save & activate**. An enabled file makes the schedule eligible for review. Under **Work → Schedules**, open **Review access** for the intended trigger. Verify the generation, prompt, acceptance criteria, costs and next three UTC times before choosing **Authorize on this Mac**. Every clone and every new generation needs separate permission.

Install the [checkout timer](#a-daily-task) once and [configure Codex](guide.md#optional-codex-adapter). Authorization alone does not install or start a timer. A tick uses the latest committed HEAD and the authorized factory. A default run has 120 seconds per stage, task type `Automation` and acceptance criteria to complete the prompt and verify the result. Runs may incur charges. **Pause and clear pending** revokes permission and leaves submitted runs visible.

Use five numeric fields in UTC for minute, hour, day of month, month and weekday (Sunday 0 or 7). Wildcards, comma lists, inclusive ranges and positive steps work. When both day fields are restricted, either may match. For example, `0 8 * * 1-5` means weekdays at 08:00 UTC. Supported descriptors are `@hourly`, `@daily`, `@midnight`, `@weekly`, `@monthly`, `@yearly` and `@annually`. Interval expressions such as `@every 5m`, named weekdays, schedule filters and run overrides remain unavailable for dispatch. Apart from the Foreman, a schedule can target only a [read-only worker or stage](#ordered-questions-and-report-targets).

The CLI lists a stable ID and a review digest for each trigger. Inspect the complete preview before passing its digest back. Each named trigger has independent permission. The unnamed trigger has its own identity.

```sh
node "$cli" schedule list
node "$cli" schedule preview "$id"
node "$cli" schedule authorize "$id" "$review"
node "$cli" schedule history "$id"
node "$cli" schedule pause "$id"
```

### Convert a UTC daily task

Select **Preview conversion** on a local UTC Codex task. Review the exact file, including private task text, acceptance criteria and any bug ID. **Create private draft** opens Automations. The CLI equivalent is `node "$cli" schedule convert "$id" "$review"` using the local preview’s `convert.review` value. Finish any existing factory draft first.

Only saving the reviewed draft writes the file. The original schedule keeps its current state until activation. Activation pauses schedules pinned to the previous generation. Return to **Work → Schedules** to authorize the new trigger. Local history stays under the original ID. Local wall-time, benchmark and restricted tasks stay local.

## A daily task

Choose **Schedules → New schedule** or select **Daily schedule** in **New run**. Fill in the task and add a schedule ID, local time and IANA zone. Select [**Review schedule →**](images/27-schedule.png) to check the next three UTC occurrences. Each occurrence scopes its own work after launch. If an older Codex schedule includes file restrictions, recreate it under a new ID. The scheduler stops those schedules before dispatch to preserve the original limits. Select **Save paused schedule**, then open **Work → Schedules** to enable it. Previewing a paused schedule does not verify future worker availability or credentials. Enabling a Codex schedule can incur recurring charges. Each delivery uses the latest committed HEAD and the reviewed factory generation. Changes to the generation stop dispatch.

From the CLI, supply `adapter` as `codex`, a `taskType` and a `task` object with the same fields as [Start run](guide.md#optional-codex-adapter).

```sh
echo '{"time":"09:00","zone":"Europe/Belgrade","adapter":"codex","taskType":"Bug fix","task":{"task":"Check that retried saves create one reminder.","acceptance":"Saving the same request ID twice creates one reminder.","seconds":600}}' | node "$cli" schedule add morning
node "$cli" schedule preview morning
node "$cli" schedule list
```
 Each schedule saves paused. Install one timer per checkout when ready for automatic dispatch. The timer inherits the paths and state directory used to generate it. Regenerate it after relocating Node or Factory.

```sh
agent=$(node "$cli" schedule agent)
label=$(printf '%s' "$agent" | jq -r .label)
plist="$HOME/Library/LaunchAgents/$label.plist"
mkdir -p "$HOME/Library/LaunchAgents"
printf '%s' "$agent" | jq -r .xml > "$plist"
plutil -lint "$plist" && launchctl bootstrap "gui/$(id -u)" "$plist"
node "$cli" schedule enable morning
node "$cli" schedule history morning
```

The timer checks every 30 seconds while logged in. A manual `node "$cli" schedule tick` checks due work once. Missed minutes stay skipped. Busy projects keep one pending occurrence per schedule. **Pause and clear pending** leaves running work alone. To turn off automatic work and unload the timer, run the following in the same shell.

```sh
node "$cli" schedule disable morning
launchctl bootout "gui/$(id -u)/$label"
```

## Generate and measure a change

Start in a checkout whose bound factory has an [offline benchmark suite](guide.md#compare-builder-behavior). Replace `records` with the suite name and `retry` with the skill to edit. These commands use the suite's discovery cases to choose one scoped instruction and compare both revisions on the frozen evaluation cases.

```sh
node "$cli" improve suggestions
node "$cli" improve experiment first-test records suite retry | jq '{draft, report}'
```

Use a listed production pattern ID in place of `suite` to select a repeated defect. Omit `retry` to edit the builder's instructions. Each target needs its own unused holdout when the revision pair changes. An offline builder measures only itself and provides no estimate of production gains.

To schedule the same offline comparison, save the following and review it with `schedule preview`. The generator pins the candidate at creation. The timer runs only enabled schedules. Use adapter `benchmark` with `suite` and a `candidate` digest to pin an already imported change.

```sh
echo '{"adapter":"experiment","suite":"records","source":"suite","target":"retry","time":"19:30","zone":"UTC"}' | node "$cli" schedule add check-retry
node "$cli" schedule preview check-retry
```

Inspect the comparison in **Improve → Experiments**. An eligible candidate still needs explicit owner approval. **Improve → Quality** shows up to six months of first-pass and agreement rates with numerator and denominator counts.

## Remote verification

Use a trusted SSH alias with a verified host key and the same owner's account on both machines. To rerun the [two-machine acceptance test](plans/12-remote.md), start in the Factory repository after installing dependencies. Replace `my-mac` with the destination alias. Both Macs need Node 24.12 or newer, Git and Herdr Core. The SSH login must work in batch mode.

```sh
SHEEP_FACTORY_LIVE_SSH=my-mac npm test -- test/live/remote-live.ts
```

The test also accepts an alias on one line in the ignored file `.remote-live-host`. Without either setting it skips the remote exercise. It transfers Factory runtime files, the pinned schemas, the reminders example and installed runtime dependencies into a new private temporary directory. It starts a synthetic delivery, intentionally loses one reply, observes the remote check twice, checks read-only behavior during an outage, revokes the grant and removes the test installation. It leaves existing projects and the user's Herdr machine registration alone.

To test two runners together, give two aliases separated by a comma. One may be a Linux host with Bubblewrap.

```sh
SHEEP_FACTORY_LIVE_RUNNERS=my-mac,my-linux node --test test/live/runners-live.ts
```

This test adds a temporary restricted key to `~/.ssh/authorized_keys` on both hosts. It removes the key and its files at the end. If the test is killed, remove the line that contains `hf-runners-` and the `hf-runners-*` folder from each host.

### Keep a remote project enrolled

For ongoing access, start with a bound checkout on the destination. The destination account needs a command named `sheep-factory-bridge` on its noninteractive PATH. For example, adapt this executable script to the destination's absolute paths.

```sh
#!/bin/sh
set -eu
cd /absolute/path/to/disposable-checkout
export PATH="$HOME/.local/bin:/opt/homebrew/bin:/usr/bin:/bin"
exec /absolute/path/to/node /absolute/path/to/sheep-factory/src/cli.ts remote serve
```

On the destination, run `node "$cli" remote grant read` in that checkout. On the client, substitute the existing SSH alias and the returned project and enrollment IDs.

```sh
node "$cli" remote enroll lab SSH_ALIAS PROJECT_ID IDENTITY
node "$cli" remote status lab
node "$cli" remote list
```

Check the machine, revision and base. The project switcher shows read-only cached status. A terminal address belongs to the destination. From a shell there, use `hc attach --observe ADDRESS`. A disconnected status request returns the last snapshot with `stale: true` and no available actions. Verify the same runs after reconnecting.

Only for an explicitly authorized start test, grant `start` on the destination. Each grant rotates the identity. Remove the old enrollment and enroll again. From the client, save a [version 1 start request](specs/03-storage.md#panel-bridge) with the destination project, base, revision, unique request and run IDs. Send it with `node "$cli" remote start lab < request.json`. After a lost reply, repeat the exact file. Confirm a single delivery on the destination. Owner decisions remain there. Run `node "$cli" remote grant off` on the destination to revoke and `node "$cli" remote remove lab` on the client to forget it. Neither action stops running work.

### Configure project runners in Desktop

1. Add the machine over SSH in Herdr Desktop. The same inventory is available in `hc machine ls`; an existing TUI registration needs to be added to Desktop. On the runner, prepare the project's checkout at the desired commit and bind the same factory revision. Install Node, Git and Herdr Core under the runner account.
2. Give Sheep Factory a dedicated SSH key and pin the runner's host key. On the runner, restrict the public key to the bridge with `restrict,command="/absolute/path/to/sheep-factory-bridge"` in `authorized_keys`. Use an unprivileged runner account. Configure a separate SSH alias on your Mac that selects this key with `IdentityFile` and `IdentitiesOnly yes`. Herdr itself uses its normal SSH login for the registered machine.
3. In the runner checkout, run `node "$cli" remote grant manage`. In Desktop, open **Machines → Configure a Herdr runner** and enter the dedicated SSH alias, remote checkout path, project ID and enrollment identity. Repeat for each checkout. Existing linked enrollments with a start grant also support dispatch. The manage grant adds remote review and run control.
4. Open **Machines → Details → Compatibility** for the linked checkout. Verify the base, revision, adapter and [runner requirements](specs/02-runtime.md#runner-and-hook-requirements). Use **Check again** to refresh linked runners and advance the remote queue.
5. In **New run**, choose **Automatic remote placement** or a named runner. The project commit and factory revision in the launch request must match the runner. **Work → Remote runs** shows the queue and offers refresh, review and decisions. The panel checks periodically while Work is open. To advance the project queue from a terminal, run `node "$cli" remote tick` in the client checkout.

A machine bridge can serve several enrolled checkouts from one private store. Its entry point needs a fixed environment. For example:

```sh
#!/bin/sh
test "${SSH_ORIGINAL_COMMAND:-sheep-factory-bridge}" = sheep-factory-bridge || exit 1
export PATH=/absolute/path/to/runtime/bin:/usr/bin:/bin
export SHEEP_FACTORY_HOME=/absolute/path/to/private/factory-state
exec /absolute/path/to/node /absolute/path/to/sheep-factory/src/cli.ts remote serve-machine
```

The macOS runner checks the workflow’s installed harnesses, sandbox and native accounts before advertising worker support. Each runner needs its own [sign-ins](guide.md#worker-harnesses). The Linux runner has no model workers yet, so it can't take runs from the panel. It needs non-setuid Bubblewrap with user namespaces enabled. The Linux service account must own the checkout and Factory state. Keep the checkout free of group and other write permissions, restrict Factory state to the service account, and use trusted parent directories. An unsupported or failed isolation profile cannot take a run.
