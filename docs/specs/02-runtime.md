# Core execution and recovery

[Documentation](../README.md) · [ADR 0001](../adr/0001-desktop.md) · [ADR 0004](../adr/0004-execution.md) · [ADR 0005](../adr/0005-trust.md)

The coordinator owns workflow progress. Core owns the terminals. The mod sends commands through the local CLI. Commands and events use the [storage contract](03-storage.md).

```mermaid
sequenceDiagram
    actor Owner
    participant Mod
    participant CLI
    participant Store
    participant Core
    participant Worker
    Owner->>Mod: Submit task
    Mod->>CLI: Create run with request ID
    CLI->>Store: Commit run and launch intent
    CLI->>Core: Dispatch labeled job
    Core->>Worker: Start in bound directory
    alt Launch confirmed
        Core-->>CLI: Terminal identity
        CLI->>Store: Bind identity
    else Reply lost
        CLI->>Core: Look up exact execution label
        Core-->>CLI: Matching terminals
        CLI->>Store: Bind one match or pause
    end
    Worker-->>Core: Exit with result artifact
    CLI->>Store: Validate result and append event
    Mod->>CLI: Refresh after reopen
    CLI-->>Mod: Timeline and allowed actions
```

## RUN-1 Ownership

The CLI starts a detached coordinator and returns a receipt to the panel. The sequence above groups both processes under CLI. The short-lived command records the request and starts or signals the coordinator. The coordinator performs worker dispatch, observation and result validation. A failed wake-up leaves the request durable for reconciliation.

```mermaid
flowchart TB
    Desktop[Herdr Desktop mod] --> CLI[Local CLI]
    CLI -->|Requests and receipts| DB[(SQLite)]
    CLI -->|Wake| Engine[Per-run coordinator]
    Tree[Open Factory tree] --> Import[Importer]
    Import --> Snapshots[Immutable snapshots]
    Snapshots --> Engine
    Engine -->|Events and projections| DB
    Engine --> Core[Herdr Core]
    Core --> Agents[Foreman and child workers]
    Core --> Checks[Independent checks]
    Agents --> Files[Private result files]
    Checks --> Files
    Files -->|Validate and hash| Engine
    DB -->|Read evidence| Evaluator[Improvement worker]
    Evaluator -->|Draft only| CLI
    CLI -->|Owner approval| Switch[Revision switch]
    Switch --> DB
```

The improvement worker receives a read-only evidence export through the coordinator. It returns draft data through a restricted channel. The CLI validates this data before persisting it. Only the owner interface can send approval commands.

Each active run has one coordinator lease with a monotonically increasing generation. Renew it while working. A replacement obtains a new generation in a transaction after expiry. Reject stale writes. Lease expiry alone never permits redispatch. A coordinator resumes a pending gate without occupying an agent terminal.

The adapter exposes capability discovery, dispatch, exact lookup, observation, terminal opening and cancellation. Verify these against the installed Core release in iteration 01. Treat protocol names here as internal contracts. Use structured arguments and a private input file for multiline text. Keep prompts out of shell interpolation and labels.

## RUN-2 Dispatch and recovery

Persist a unique execution ID for each launch, including coordinator startup. Claim dispatch once before contacting Core. Save machine, project, run, stage, attempt, execution ID and input digest. Reconcile claimed intents on restart, timeout and manual refresh.

| Observation | Required behavior |
| --- | --- |
| Intent still unclaimed | One coordinator can claim it atomically |
| One exact match with expected machine and identity | Attach and observe the existing job |
| Zero matches after claim, multiple matches or identity conflict | Enter inspection and retain diagnostics |
| Blocked agent | Show input needed and open its terminal on demand |
| Wait timeout or Core unavailable | Keep the job unresolved and back off |
| Confirmed exit with missing, mismatched or invalid output | Mark the attempt failed and preserve evidence |
| Cancel requested | Stop only the bound job and confirm exit before releasing the writer |

A user can reconcile again or close an unresolved attempt after verifying that the worker stopped. Record who confirmed it and why. Closing applies to inspection and canceling, is refused while Core lists a live terminal for the attempt or is unreachable, and ends the run as canceled. Use `delivery close ID REASON` or **Close attempt** in the panel. A new attempt gets a new ID. Never infer cancellation from a disconnected client.

## RUN-3 Results

For the first Codex adapter use a finite job and a schema-validated result file per execution. Require a successful exit, expected execution ID, input digest, declared result type and valid payload. Reject symlinks outside the output directory, stale files and unknown fields. The coordinator hashes captured outputs. A job claiming success cannot satisfy an independent check.

The foreman needs a resumable session for inline stages. Refuse workflows needing unsupported session continuity. Distinct child runs get fresh sessions. Store a session reference separately from the terminal ID.

## RUN-4 Trust boundary

Only trusted local repositories qualify. Start with a harmless fixture and no credentials. Give the builder writes only to its worktree and bounded output path. Deny access to factory state, approval commands, host control sockets, shared Git metadata and unrelated paths. Reviewers and scorers receive read-only inputs and private output paths.

Run project checks under equivalent restrictions in a disposable copy. Treat logs, diffs, repository instructions and model answers as data. Resolve executable paths and allowed commands from the owner's trusted configuration. If the adapter cannot enforce a required boundary, reject the run before dispatch. Report which capability failed.

### Offline trial isolation

The benchmark coordinator checks the macOS sandbox before dispatch. Read regular Git blobs directly, with lazy fetch, replacement objects and network protocols disabled. Include only the declared modules. Each arm receives its own temporary builder directory containing the pinned program and a JSON input. The coordinator validates returned edits before applying them to a separate fresh module tree. The judge receives that tree and one frozen test script per invocation.

All three invocations share one trial deadline and use the read-only sandbox and Node permissions. They have no Git metadata, API credentials, network, child process access or control channel. Empty or inconsistent test totals cannot pass. Only run trusted suites. The adapter executes the solution and its tests in one Node process, so a hostile solution could interfere with the test harness.

The foreground CLI polls cancellation for the current project and experiment. An interrupt records cancellation. The coordinator kills its own active child, waits for exit, removes its temporary directories and skips remaining slots. A hard coordinator crash leaves a partial history. Inspect it and use `benchmark cancel ID` to close the record. There is no automatic redispatch.

## Runner and hook requirements

[ADR 0049](../adr/0049-runner-requirements.md) defines placement. Resolve the foreman, nested workers and every possible conditional route before launch. An off-path worker only constrains a run that targets it. Checks, sessions and rework stay on that machine. Admission uses the pinned factory and project commit and repeats before every stage.

| Requirement | First adapter |
| --- | --- |
| Runtime default | Existing macOS demo and Codex profiles. Linux retains the isolated offline demo. |
| Named macOS runner | Native macOS with the host architecture. An explicit `aarch64` or `x86_64` must match the Node process. |
| Linux container, Windows, pinned OS version, reserved CPU or memory | Preserve the definition and block affected runs. The Linux demo cannot satisfy a container request. |
| Computer use, registry credentials, setup commands | Block affected runs. Never pull an image, fetch a secret or run setup. |
| Repository | One local, non-deferred repository. Builder proposes edits within the approved scope. Other workers have no write authority. |
| MCP servers | Worker servers with an `x-herdr-tools` list run through the MCP broker on the machine that runs the stage. Each machine approves the entry and keeps its own secrets and sign-ins. See [MCP servers](#mcp-servers). |
| Network, secrets, custom authentication | Existing sandbox and local credential checks only. Worker secrets reach only MCP servers. Unsupported effective declarations prevent creating an execution plan. |
| Hooks | Repository-backed `cursor` command hooks at the proposed patch boundary, on macOS. Other formats, events and absolute sources prevent execution even when non-strict. |
| Benchmarks | Separate execution path. Decline revisions with execution policies. |

### MCP servers

[ADR 0064](../adr/0064-mcp-servers.md) defines the rules. A worker declares servers under `mcpServers` in `worker.md` or inherits them from `workerDefaults`. Each entry lists the tools the worker may call in `x-herdr-tools`. A URL entry that needs a token names it with `x-herdr-auth: {header, scheme, secret}`, and the worker lists the secret in `secrets`. A command server receives every worker secret as an environment variable.

Before a stage, the machine checks that each server is approved for this exact entry (approvals are kept per entry, so older runs keep theirs), has its secrets or sign-in, and passed its last check. The stage starts a broker outside the sandbox. The broker starts command servers in the run's worktree, connects to URL servers with the stored credential, and serves each server on one loopback port with a random token. Codex reaches only that port. The broker lists only the allowed tools and refuses a call to another tool or with a path outside the worktree. It checks arguments whose key names a path, values that are a single path and `file://` URIs. It doesn't scan code or prose. It records each call's tool, size, digest, duration and outcome, plus the refused path, as stage evidence.

The server list includes the digest of each active entry. The panel counts ready machines only when the entry in the editor matches that digest. A new or changed entry shows **Not active** until activation.

Files a server changes in the worktree during the build stage join the candidate when they are in the scope. A change outside the scope stops the run for inspection. Ignored files and system files such as `.DS_Store` are deleted first. Changes in other stages are discarded, and the stage summary names them.

For successful tool responses the broker assigns IDs to up to 32 PNG images totaling at most 32 MiB per stage. Each must be an 8-bit RGB or RGBA non-interlaced PNG up to 8 MiB and 8 megapixels, with neither side over 4096 pixels. Analysis and build workers may select up to four as artifacts. Keep binary data out of the tool log, worker JSON and panel replies. See [ADR 0068](../adr/0068-preview-decisions.md).

### Hooks

[ADR 0060](../adr/0060-cursor-hooks.md) defines the format. Set `runner: backend` in worker frontmatter or under `workerDefaults`. Define `runners/backend.yaml` with `platform: {os: macos}`. A missing or null worker runner inherits the default. A missing referenced file is invalid.

For the reminders fixture, place this top-level block in `factory.yaml`.

```yaml
hooks:
  - format: cursor
    repository: {owner: example, name: reminders}
    path: .cursor
    strict: true
    onAsk: deny
```

Commit `.cursor/hooks.json` and its scripts. Commands run from the project root.

```json
{"version":1,"hooks":{"preToolUse":[{"command":"node .cursor/hooks/guard.mjs","matcher":"Write|Delete","timeout":10,"failClosed":true}]}}
```

```js
import { readFileSync } from "node:fs";

const { cwd, tool_input } = JSON.parse(readFileSync(0, "utf8"));
const path = tool_input.file_path.slice(cwd.length + 1).toLowerCase();
const blocked = path === "config/release.json";
console.log(
  JSON.stringify({
    permission: blocked ? "deny" : "allow",
    user_message: blocked ? "Change release settings by hand." : undefined,
  }),
);
```

The coordinator runs each matching hook once per proposed file, before applying any file. `tool_name` is `Write` or `Delete`. `tool_input` has an absolute `file_path` and, for a write, the full `content`. `user_email` and `transcript_path` are always null. The first denial stops evaluation and withholds the entire patch.

| Result | Effect |
| --- | --- |
| `permission: allow`, or exit 0 without output | Continue. An allow never overrides a denial or widens the scope. |
| `permission: deny`, or exit 2 | Withhold the patch and pause for inspection. Resume requests a new proposal subject to the same hooks. |
| `permission: ask` | Nobody can answer, so the write is denied. `onAsk: fail_run` ends the run as failed. |
| Another exit code, invalid output or a timeout | Deny if the source is `strict` or the hook sets `failClosed`. Otherwise record the failure and continue. |
| No output with `failClosed` | Treat as a failure. |
| `updated_input` | Deny. Sheep Factory cannot apply changed input. |

`timeout` is in seconds, 10 by default and 60 at most. All hooks for one patch share 60 seconds. Only `command`, `type`, `matcher`, `timeout` and `failClosed` are accepted.

Each check runs in a temporary directory that contains only the hook folder from the pinned base. The macOS sandbox denies the network, your files, credentials and writes outside `$TMPDIR`. Commands can use Node and the tools in `/bin` and `/usr/bin` that work without Xcode. The current checkout is not visible, so a hook sees only the proposed change.

Worker hooks replace inherited hooks, including an explicit empty list. Factory hooks always follow them. The folder can hold up to 64 regular files and 1 MiB, with a `hooks.json` of at most 16 KiB. The loader shares a two-second budget per assessment. Reject missing, linked, oversized, malformed and timed-out sources, including non-strict ones. `allowDeferred` grants no permission to fetch a checkout. Only an already attached repository qualifies.

Keep hook origin, order, attempt, worker, tool, path, digest and result in policy evidence. Include it in the reviewed evidence digest. A denial also shows up to 300 characters of the hook's message, so a script must not print secrets. Never copy local grants, environment values or command text into the report.
