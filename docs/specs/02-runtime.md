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
