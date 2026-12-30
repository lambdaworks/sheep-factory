# Data and command contracts

[Documentation](../README.md) · [ADR 0002](../adr/0002-storage.md) · [ADR 0004](../adr/0004-execution.md) · [ADR 0005](../adr/0005-trust.md)

The proposed store lives under the owner's private application data directory. The coordinator controls database access. The panel queries a local CLI. Artifact bytes stay outside the project checkout.

```mermaid
erDiagram
    PROJECT ||--o{ REVISION : owns
    PROJECT ||--o{ TASK : scopes
    TASK ||--o{ RUN : groups
    REVISION ||--o{ RUN : pins
    RUN ||--o{ EXECUTION : dispatches
    RUN ||--o{ CANDIDATE : produces
    CANDIDATE ||--o{ CHECK_RESULT : requires
    CANDIDATE ||--o{ SCORE : receives
    CANDIDATE ||--o| DECISION : receives
    PROJECT ||--o{ PROPOSAL : owns
    PROPOSAL ||--o{ COMPARISON : measures
    PROPOSAL ||--o| ACTIVATION : authorizes
```

## DATA-1 Identity and persistence

Use opaque unique IDs, UTC timestamps, SHA-256 content digests and project-scoped foreign keys. Store the source Git commit separately. An execution is one process invocation. An attempt is one builder candidate cycle. A logical task groups retries and linked replacement runs.

| Record | Required state or constraint |
| --- | --- |
| Project | Machine ID, canonical Git root, trusted settings reference, active revision, generation |
| Revision | Immutable manifest digest, source digest, parent, schema version, resolved configuration |
| Task and run | Task type, description, acceptance case, task ID, base SHA, revision, mode, status, row version |
| Execution | Run, stage, attempt, generation, unique launch label, input digest, adapter, model, terminal reference, timestamps, outcome |
| Candidate | Run and attempt unique together, tree, base, patch digest, check plan digest, review digest |
| Artifact | Content digest, kind, size, project, redaction status, availability |
| Check result | Candidate, command identity, environment digest, exit, logs, elapsed time |
| Decision | Gate ID, candidate, evidence digest, owner, disposition, reason, time |
| Score and outcome | Candidate, scorer version, raw label, score, recommendation time, owner label, later corrections |
| Proposal and comparison | Base, proposed digest, linked cases, protocol, results, state |
| Activation | Previous and next revision, evidence digest, actor, generation, undo reference |
| Event and receipt | Aggregate, ordered sequence, type, schema version, request ID, payload hash, stored result |

## DATA-2 Commands and consistency

Use a versioned JSON request on stdin and one JSON response on stdout. Send diagnostics to stderr. Local owner identity comes from the trusted bridge. A request body cannot grant privileges.

```json
{
  "version": 1,
  "command": "decide",
  "requestId": "req-18",
  "projectId": "project-a",
  "runId": "run-42",
  "expectedVersion": 7,
  "gateId": "gate-2",
  "candidateDigest": "<sha256>",
  "evidenceDigest": "<sha256>",
  "disposition": "rework",
  "reason": "Missing retry test"
}
```

Read commands include `list`, `show`, `validate` and `history`. Mutations include `create`, `cancel`, `reconcile`, `decide`, `compare`, `approve`, `reject` and `undo`. Return `ok`, `requestId` and either `result` with the new version or `error` with a stable code and display message. Distinguish `invalid`, `unsupported`, `forbidden`, `stale`, `conflict`, `unavailable` and `needs_inspection`.

Check the request receipt before the expected version. Return the saved response for identical retries. Reject reused IDs with different payloads. In one transaction check scope and version, append events, update projections and save the receipt. Assign event sequence in commit order per aggregate. Rebuild projections from events in a test. Never replay external side effects during rebuild.

### Panel bridge

New delivery candidates store an optional `fileCount` from the frozen Git path list. The Desktop run summary reads that count from the snapshot. Older records and deliveries without a candidate return null. File counts are display metadata and have no effect on approval.

The [Desktop bridge](../../src/panel/bridge.ts) uses the same version 1 identity and receipt rules. Run `node src/cli.ts panel snapshot [RUN_ID]` in a local checkout for the project summary and optional detail. `panel blueprint [DIGEST]` inspects a stored revision. Omitting the digest selects the active revision or the newest stored revision in an unbound checkout. The graph includes each worker source, harness, reasoning level, declared inputs and outputs, effective skills and the task scorer when configured. This inspection also returns the prompt source for each stage. `panel source DIGEST-INDEX` returns the project ID, revision, file path and stored UTF-8 content. The index is zero-based in the graph's source list.

`panel artifact JSON` reads one artifact from a run’s verified evidence. Pass `runId`, `id`, `dark` and the Desktop `home` to draw a preview. For a PNG the reply has a verified local path, dimensions and digest. For text artifacts the reply has the `source` and either a preview `path`, `width` and `height` or a `reason`. Pass `target` instead of `home` to save a copy in that folder. Neither changes the run.

`node src/cli.ts panel models` reads the [bundled model catalog](04-factory.md#cfg-6-model-discovery-and-compatibility). Return `projectId`, `source` (bundled, missing or unavailable) and `models`. Expose up to 100 unique visible IDs in catalog order. Each entry has `id`, `levels` (strings or null for unknown) and `api` (boolean or null). A failed lookup returns an empty list. Desktop loads it once per checkout session, outside snapshot polling. Ignore responses from a previous checkout. No receipt or stored revision contains the catalog.

A successful `reviewFactory` response includes `modelPlan` for the resolved candidate. It contains ordered stages with worker, model and reasoning, and the optional scorer model. For edits to an existing checkout during setup the response includes `setupFolder`. For a new Desktop starter the response also lists `destination` and `files`. Bind the review digest to the folder path and identity as well as the candidate.

For extended blueprints, persist the cursor, scope frames, route assessments and adapter session references with the delivery. Run detail exposes `visits`, `routeLog` and public reports for inspection. Keep adapter storage keys private. A local `start` request may carry `replaces` for a discarded, exhausted run in the same project. Retain the link on the new delivery and include it in receipt identity.

Run detail includes the current terminal address and execution ID when assigned. No worker arguments or credentials are needed for the link. Historical links use the addresses and identities recorded on their events.

The mod allocates a private request file with `panel prepare`, writes the JSON with exclusive creation and calls `panel send TOKEN`. The CLI consumes the file once. The mod allocates its next request file after each write so the following write starts the CLI once. It discards an allocation after ten minutes. `panel prepare` removes request directories unused for an hour. Calling `panel send` without a token reads the request from stdin instead. Every mutation names the current project and a unique request ID. Replay the original payload and ID after a lost reply.

| Command | Additional inputs |
| --- | --- |
| `openFactoryDraft` | Requested source digest. Resume the project’s saved draft when present. Return pinned editable files, edits, token, and the resolved form or a diagnostic. Include unfinished Visual input if conversion failed. |
| `autosaveFactory` | Source, previous token or null, current file edits and `visual`. Use null for files or an object with `changes`, `skills` and selected `index` for a form. |
| `visualFactory` | Source digest, draft token or null, current edits, sparse string fields in `changes` and an array of `skills`. Pass empty changes and skills to open the form. |
| `saveFactoryDraft` | Source digest, previous token or null, and an array of edits with path and content |
| `discardFactoryDraft` | Expected draft token |
| `reviewFactory` | Source, base digest or null, generation, mode, token and edits. Only `edit` accepts a draft. Use a null token and empty edits for `revision`, `disk` or `decision`. Pass the eligible `decision` envelope for approval or undo. Resolve conflicts using `resolution` with the disk fingerprint and choices by path (`disk`, `draft` or `combine`). First-time starter edits require a project `destination`. |
| `activateFactory` | Reviewed input plus exact candidate and comparison digests, including the reviewed destination for creation. Set `saveOnly` to true to write reviewed repository files without activation. |
| `createFactory` | `name` (1–120 characters), `model` (Codex ID), optional `reasoning` (defaults to `medium`, `off` uses the Codex default), `maxAttempts` (positive integer), `shadowThreshold` (0–10) and an absolute `destination`. The starter stays private until confirmation. |
| `previewDestination` | Validate an absolute `directory` inside this checkout without writing files. |
| `previewImport` | Read an absolute local `directory`. An empty project subdirectory returns `empty` and `directory` for the starter path. Otherwise return the revision, `valid`, `executable` and `diagnostics` without saving a revision or receipt. Executable previews include worker and prompt counts and check commands. Source-only previews list file paths. |
| `import` | Absolute local `directory`. Setup includes the previewed `revision` and rejects changed files. History accepts the original directory-only request. A source-only snapshot cannot be bound. Keep its diagnostics and original files available for private edits. |
| `linkMachine` | Enrollment `name`, destination `project` and `identity`. Check all three against the current machine and save the association with the local project in the receipt transaction. |
| `bind` | Imported revision digest. New starters require review and creation before binding. |
| `preflight` | Same fields as start plus generation and daily, either null or a schedule key, local time and zone |
| `start` | Run ID, version zero, Git base, revision, task type, adapter and task with acceptance, seconds and optional bug ID. Local starts may add a top-level `target` with `worker` or with `stage` and `sourceRun`. |
| `cancel`, `resume` | Run ID and expected version |
| `answer` | Run ID, expected version, `gate` copied from the current `pendingGate` and a nonempty `answer` up to 8,192 characters. When `choices` are present, require one of those values and allow optional `feedback` up to 8,192 characters. Reuse the exact request on retry. |
| `decide` | Run ID, expected version, gate ID, both digests, disposition and optional reason. Rework and discard require a reason. |

`visualFactory` is a read. Return the resolved form with `values`, ordered `stages`, available `workers`, `skills` and optional scorer path. After a valid change also return the complete updated edits relative to the starting snapshot. On a resolution error return a diagnostic. Conversion never saves a draft or switches revisions.

The optional `workflow` object names one `kind`. Use `gates` with a stage and ordered `gates` array of name, prompt, outputs and optional when. This operation preserves the final disposition. Stage operations also name a source `stage`. Use `insert` with a new name, worker and prompt to insert after that stage. Use `moveAfter` with an existing reporting stage in `name` to place it immediately after `stage` and reconnect its former neighbors. Reject moves after Review, self-links and moves of required stages. Use `remove` to reconnect its neighbors or `assign` with an existing worker. Use `create` with name, instructions, model, reasoning and fallback to create and assign a worker atomically. Convert the validated response to ordinary file edits before autosaving. Keep unconfirmed previews in the panel.

Use `newWorker` with name, role, instructions, model, reasoning and fallback to create an unassigned definition. Use `deleteWorker` with the worker name and, when assigned, a replacement in `worker`. Resolve the entire draft after rewriting assignments and deleting the worker's files. Each worker in the returned form includes its file and field prefix. Workers used by several stages share one set of inputs. A stage's `outputs` field edits the expected output.

Field keys are `name`, `model`, `reasoning`, `attempts`, `threshold`, `sampling`, `gate` and, when configured, `rubric`, `passing` and `scorerModel`. Prefix worker fields with the zero-based stage index, for example `1.model`, `1.fallback`, `1.reasoning`, `1.instructions` and `1.prompt`. Each skill edit carries a worker name (empty for shared), name and body. A null body removes a skill. File edits use null content for removed skills, worker definitions and stage prompts. See [CFG-5](04-factory.md#cfg-5-visual-editing).

Automatic saves use a receipt and compare the previous token. Return the new token and optional diagnostic. A null result token means the draft has returned to its starting files. Invalid YAML is saved as text. On a failed form conversion, retain `edits` and `unfinished` together in the private JSON column. The latter includes form fields, skill edits, stage index and diagnostic. A fresh skill is marked `fresh` to distinguish creation from replacement. The next valid save returns to the ordinary file array. Existing array drafts remain readable. See [ADR 0026](../adr/0026-inline-factory-editing.md).

Opening and reviewing a draft are reads. Review returns a diagnostic, a blocked approval or the exact candidate, comparison digest, base, generation and file changes. A repository review includes the directory, fingerprint, conflicts, number of writes and any separate activation diff. Resolve all conflicts and review again before confirmation. Save, discard and activation use separate command receipts. The request file limit is 96 KiB plus 8 MiB for the five commands carrying edits. All other commands retain the 96 KiB limit.

[Start](../../src/delivery/submit.ts) takes the task description, acceptance criteria, seconds and optional bug ID. Reject obsolete `task.files` requests so a caller never silently loses a requested restriction. Scope is determined after queueing.

[Preflight](../../src/panel/preflight.ts) is a read through the private request channel. It validates project identity and returns project ID, base, revision, generation and either an authentication mode or the next three UTC occurrences. An inspection revision returns its blocking diagnostic before contacting Core. No receipt, worktree, schedule or delivery is created. Start and schedule require their own requests.

When discovery is available, `panel improve` includes `improve.monitor` with the active revision, evaluator, threshold, reviewed task count and labeled task count. Count each logical task once using its latest reviewed first candidate for this revision and evaluator. The labeled count requires a known outcome and usable score. This aggregate includes all task types. Discovery still uses the most recent 100 eligible tasks per type. Neither count changes replay eligibility.

Desktop includes the approval or undo request in a file review. The JSON CLI verifies the exact decision, writes its files under the receipt lock and switches to the verified revision. It refuses a pending decision or files differing from both revisions. Read `improve list` for the exact version 1 envelope in each eligible item's `approval` field. Read `improve history` for the current `undo` envelope. Supply those records unchanged to `node src/cli.ts json`. The trusted local account supplies the actor.

| Command | Fields beyond version, project ID and request ID |
| --- | --- |
| `approve` | `base`, `generation`, `candidate`, `proposal`, `comparison`, `experiment` (null for threshold replay) |
| `undo` | `base`, `generation`, `activation`, `previous` |
| `rejectBenchmark` | `experiment`, `proposal`, `comparison`, `reason` |
| Panel `reject` | Threshold `proposal` and `reason` |

Schema version 8 adds append-only `revision_events`. A unique decision covers each proposal. A unique switch covers each generation. The decision, active binding, candidate registration when needed and receipt commit under one SQLite writer lock. An undo references its approval digest. The delivery's first snapshot records `factoryGeneration` beside its revision. Pre-migration production deliveries belong to the initial generation. Backups retain revision events, receipts and all referenced factory snapshots.

Schema version 7 adds append-only `benchmark_events` keyed by project, experiment, kind and trial ordinal. The CLI writes a plan under a write lock before dispatch, then appends individual trial outcomes, cancellation or completion. The report verifies each event digest and derives missing slots from the plan. The database backup carries this history and both imported factories. Rerunning also requires the original Git objects.

Schema version 6 adds append-only `improvement_events`. Its project and pinned revision reference the imported factory. The proposal ID is the SHA-256 digest of the canonical draft, including the proposed diff, validated candidate digest and reserved task identities. Each comparison stores the frozen comparison inputs, per-case decisions, totals and result digest. A rejection stores the actor, rationale and supporting IDs at rejection. Backup and restore retain the records without changing the active binding.

Schema version 5 adds append-only `quality_events`. Each entry references the delivery version visible at insertion. Shadow entries use the gate ID and both candidate and evidence digests. Existing owner decision events carry the optional reason category. Score requests and claims are unique per run. Cost entries are unique per attempt and corrections link back to the accepted digest. A backup preserves all entries. Projection rebuild never invokes a scorer.

Schema version 4 adds a per-project delivery coordinator record. A refresh may wake a missing observer for a registered active delivery in the original store. Reading an old backup never starts work in the original directory.

For shared imports, `previewImport` reports source identities and, after selection, pinned commits. The owner can supply a `repositories` mapping of identity to absolute Git directory and an optional `addition` containing an alias and import YAML. Repeat these inputs with the preview revision on `import`. Reject a changed result. The mapping is excluded from the manifest.

## DATA-3 Evidence lifecycle

For [shared components](04-factory.md#shared-components), the manifest lists local files separately from pinned source and effective documents. Track the latter objects in `factory_files` under `@shared/<alias>/` and `@effective/` for backup and collection. These private keys are never checkout paths. Read and verify every referenced digest before using a revision.

Write artifacts to private temporary files, verify hashes and rename atomically before publishing references. After interruption, collect only confirmed unreferenced files. Missing evidence blocks approval and replay. Keep retained metadata visible with an unavailable marker.

Default to redacted excerpts and structured results. Disable raw terminal capture by default. Exclude secrets from events, arguments and exported diagnostics. Preserve the exact local candidate in protected storage. Mark evidence unsuitable for sharing if safe redaction loses meaning.

Keep evidence until explicit owner cleanup in the local prototype. Preview affected runs and preserve active inputs, rollback revisions and pending comparisons. Record deletion events without duplicating removed content. Back up the database and referenced artifacts together before migrations. Refuse newer schemas and test restoration against a temporary store.

Schema 9 adds checkout identities and opt-in counts, machine capacity, schedules, UTC occurrence receipts, destination permissions and cached metadata. Schema 10 records the baseline, candidate, discovery source and evidence for generated changes. Existing histories retain their IDs. A checkout first seen before schema 9 records its Git marker identity on its next open.

| Panel command | Additional fields |
| --- | --- |
| `activity` | `value` set to `on` or `off` for local Herdr badges and alerts |
| `counts` | `value` set to `on` or `off` for this project |
| `rebind` | `value` set to the previous project ID in a moved checkout |
| `schedule` | `key`, `operation`, `spec`, `revision` and `generation`. Use a null spec to pause or enable an existing schedule. |

Schema 20 adds private event grants, project delivery IDs and an attempt log. Read `panel events` for the Runs snapshot, active custom triggers and the last 50 attempts per trigger. The `eventAccess` mutation takes `key`, `operation` (authorize or pause) and the exact `review` digest. The `copyEvent` command copies a dry-run example generated from the event name and filter definition. It creates no receipt. See [ADR 0045](../adr/0045-local-events.md).

Schema 24 adds `webhook_receipts`, which link a source and the sender's delivery ID to a project delivery. Webhook secrets are owner-only files under `secrets/` in the private store, named by a digest of the project and secret name. They are never copied to the database, a backup or a restored store.

Use `panel schedules` for a single checkout's schedule list. Return `projectId`, `root`, `activeRevision`, `generation`, `refreshed` and `schedules`. Each row contains `id`, `enabled`, `spec`, upcoming UTC times in `next` and the five newest occurrences in `recent`. Read the binding and schedule rows in the same SQLite transaction. Full occurrence history remains available through `schedule history`.

Panel snapshots expose the current checkout’s local preferences as the booleans `showActivity` and `showProjectCounts`. Read `panel projects` for local project metadata, shared count summaries, the current project's schedules and cached destinations. An optional JSON array of absolute local space folders adds available, unbound checkouts to the response with a null revision. Resolve their project IDs without registering them. [Operations](../operations.md) covers enrollment, installation and recovery.


During first setup, panel snapshots list discovered factory directories in `discovered`. Starter creation uses a private journal per project. Reconcile against the receipt under the writer lock before discovery or retry. See [ADR 0041](../adr/0041-repository-factory.md).

Schema 19 adds `factory_checkout` keyed by project. Store the relative folder, last saved revision, whether it was saved separately and any pending decision. Recover the original folder from the initial binding when possible. A private save journal records changed paths and file identities until the receipt determines recovery. A panel snapshot can report `interruptedSave` after rollback. See [ADR 0042](../adr/0042-repository-saves.md).

`factory status` includes a draft summary with source, changed paths and unfinished state. The `repository` field reports the folder, saved and disk revisions, changed and deleted paths, differences from active, pending approval status and any read or resolution issue. An unbound project has a null repository. A binding without a project folder is invalid.

Schema 16 adds nullable `starter_destination` to `factory_imports` for reopening a private starter before first activation. Existing imports remain unchanged. Databases from the onboarding branch already have this column and lack `runner_queue`. The upgrade applies the missing runner migrations and preserves completed factory migrations. See [ADR 0040](../adr/0040-starter-destination.md).

Schema 12 adds `project_destinations`, keyed by local project, machine and enrollment name. Existing enrollments start unlinked. Removing an enrollment removes its links. The directory reports `linked` for the requested checkout. The remote protocol and snapshot contents are unchanged. See [ADR 0038](../adr/0038-project-machines.md).

Schema 13 adds optional Herdr profile and checkout bindings to project destinations and an explicit remote management grant. The project-scoped runner queue records the original start payload, selected enrollment and destination receipt. It commits the assignment before contacting the runner. Reusing a request ID with different input fails. A missing acknowledgement preserves the assignment for reconciliation using the same request. A moved checkout with runner queue history under its new project ID cannot be rebound to another project ID.

Schema 14 records whether a runner assignment is pending transmission, on its first send or on a retry. Existing assignments without a marker may have been sent. Mark the send before contacting a runner. Release an unsent assignment or an attempt with a durable no-start receipt. A refusal before admission can release an assignment only if no other transmission could have started it.

Schema 15 records when the owner has stopped retries for an unresolved runner start. The queue keeps its request, transmission state and assigned runner. It accepts a receipt returned by a send that was already in flight. A stopped request cannot claim another send.

Schema 11 stores one saved draft per project with its immutable source, token and edited text. It extends revision events with manual changes and restorations. The migration preserves event order, digests, append-only triggers and generation uniqueness. Draft contents stay in SQLite. The source and activation objects use the existing revision backup rules.

Schema 21 stores the machine name the store first used. macOS can rename the host when the network changes, so project keys, capacity, remote replies and job records use the stored name instead of the current host name. An existing store adopts the machine name its projects already use.

Schema 22 lets a `reported` delivery release the project's writer slot and adds `event_grants.source_run`, the accepted run a stage trigger may read. See [ADR 0047](../adr/0047-ordered-gates.md).

Schema 23 adds `occurrences.pid`, the process that owns a claimed benchmark. It is null in every other state. The migration moves the process ID out of the detail text of a running claim.

Schema 25 adds `live_events`, the append-only plan, approval, claims, answers and trials of [live comparisons](07-improvement.md#live-comparisons). Offline evidence stays in `benchmark_events`.

Schema 26 adds `factory_checkout.committed`, the factory folder tree in the last commit the store handled, and `factory_checkout.pending`, a committed revision that waits for owner review or the error that made it unusable. Delivery snapshots may carry `draftFactory` for a run that used uncommitted factory files. See [ADR 0054](../adr/0054-committed-factory.md).

Schema 27 adds `factory_disconnects`. A disconnected project retains its generation, checkout-relative folder and receipt ID for recovery. A new import records the setup revision. Rebinding advances the previous generation and clears the disconnected state. See [ADR 0059](../adr/0059-disconnect-factory.md).

Schema 28 drops the `delivery_writer` index, allows a machine capacity of 0 for Unlimited and adds `project_settings.parallel`. See [ADR 0063](../adr/0063-run-queue.md).

Schema 29 adds `mcp_approvals` and `mcp_probes`, keyed by project and server name. An approval holds the digest of the approved entry. A probe holds the digest it checked, whether the server answered, a short state and detail, and the tool names it offered. Neither table holds a secret. Secret values and sign-ins live in `mcp-credentials/` in the store root, a private folder with one owner-only file for each project and server. See [ADR 0064](../adr/0064-mcp-servers.md).

Schema 30 adds the entry digest to the key of both tables, so a project keeps one approval and one probe per server entry. A run started on an older entry keeps its approval when the entry changes. See [ADR 0065](../adr/0065-content-repositories.md).

Schema 31 adds `project_settings.activity`. Copy `counts` once for existing rows and default new rows to 1. Keep `counts` off by default. See [ADR 0069](../adr/0069-activity.md).
