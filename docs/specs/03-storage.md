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

The [Desktop bridge](../../src/panel/bridge.ts) uses the same version 1 identity and receipt rules. Run `node src/cli.ts panel snapshot [RUN_ID]` in a local checkout for the project summary and optional detail. `panel blueprint [DIGEST]` inspects a stored revision. Omitting the digest selects the active revision or the newest stored revision in an unbound checkout. The graph includes each worker source, harness, reasoning level, declared inputs and outputs, effective skills and the task scorer when configured. This inspection also returns the prompt source for each stage. `panel source DIGEST-INDEX` returns the project ID, revision, file path and stored UTF-8 content. The index is zero-based in the graph's source list.

`node src/cli.ts panel models` reads the [bundled model catalog](04-factory.md#cfg-6-model-discovery-and-compatibility). Return `projectId`, `source` (bundled, missing or unavailable) and `models`. Expose up to 100 unique visible IDs in catalog order. Each entry has `id`, `levels` (strings or null for unknown) and `api` (boolean or null). A failed lookup returns an empty list. Desktop loads it once per checkout session, outside snapshot polling. Ignore responses from a previous checkout. No receipt or stored revision contains the catalog.

A successful `reviewFactory` response includes `modelPlan` for the resolved candidate. It contains ordered stages with worker, model and reasoning, and the optional scorer model. The file comparison and activation request remain unchanged.

Run detail includes the current terminal address and execution ID when assigned. No worker arguments or credentials are needed for the link. Historical links use the addresses and identities recorded on their events.

The mod allocates a private request file with `panel prepare`, writes the JSON with exclusive creation and calls `panel send TOKEN`. The CLI consumes the file once. Calling `panel send` without a token reads the request from stdin instead. Every mutation names the current project and a unique request ID. Replay the original payload and ID after a lost reply.

| Command | Additional inputs |
| --- | --- |
| `openFactoryDraft` | Requested source digest. Resume the project’s saved draft when present. Return pinned editable files, edits, token, and the resolved form or a diagnostic. Include unfinished Visual input if conversion failed. |
| `autosaveFactory` | Source, previous token or null, current file edits and `visual`. Use null for files or an object with `changes`, `skills` and selected `index` for a form. |
| `visualFactory` | Source digest, draft token or null, current edits, sparse string fields in `changes` and an array of `skills`. Pass empty changes and skills to open the form. |
| `saveFactoryDraft` | Source digest, previous token or null, and an array of edits with path and content |
| `discardFactoryDraft` | Expected draft token |
| `reviewFactory` | Source, base digest or null, generation, mode (`edit` or `revision`), token and edits. Revision mode requires a null token and empty edits. |
| `activateFactory` | Reviewed input plus exact candidate and comparison digests |
| `createFactory` | `name` (1–120 characters), `model` (Codex ID), `maxAttempts` (positive integer), `shadowThreshold` (0–10) |
| `import` | Absolute local factory directory selected by the owner |
| `bind` | Imported revision digest |
| `suggestFiles` | Same fields as preflight with `adapter: "codex"` and `task.files: []` |
| `preflight` | Same fields as start plus generation and daily, either null or a schedule key, local time and zone |
| `start` | Run ID, version zero, Git base, revision, task type, adapter and task with acceptance, files and seconds |
| `cancel`, `resume` | Run ID and expected version |
| `decide` | Run ID, expected version, gate ID, both digests, disposition and optional reason. Rework and discard require a reason. |

`visualFactory` is a read. Return the resolved form with `values`, `stages`, `skills` and optional scorer path. After a valid change also return the complete updated edits relative to the starting snapshot. On a resolution error return a diagnostic. Conversion never saves a draft or switches revisions.

Field keys are `name`, `model`, `reasoning`, `attempts`, `threshold`, `sampling`, `gate` and, when configured, `rubric`, `passing` and `scorerModel`. Prefix worker fields with the zero-based stage index, for example `1.model`, `1.fallback`, `1.reasoning`, `1.instructions` and `1.prompt`. Each skill edit carries a worker name (empty for shared), name and body. A null body removes a skill. File edits use null content only for deleted standalone skills. See [CFG-5](04-factory.md#cfg-5-visual-editing).

Automatic saves use a receipt and compare the previous token. Return the new token and optional diagnostic. A null result token means the draft has returned to its starting files. Invalid YAML is saved as text. On a failed form conversion, retain `edits` and `unfinished` together in the private JSON column. The latter includes form fields, skill edits, stage index and diagnostic. A fresh skill is marked `fresh` to distinguish creation from replacement. The next valid save returns to the ordinary file array. Existing array drafts remain readable. See [ADR 0026](../adr/0026-inline-factory-editing.md).

Opening and reviewing a draft are reads. Review returns either a diagnostic or the exact candidate, comparison digest, base, generation and file changes. Save, discard and activation use separate command receipts. The request file limit is 96 KiB plus 8 MiB for the five commands carrying edits. All other commands retain the 96 KiB limit.

[Suggest files](../../src/panel/suggest.ts) is a one-time advisory request. Check the project, commit, revision, generation, task, worker and either capacity or schedule details before contacting Codex. Send the task, acceptance and at most 300 committed paths to the [isolated planner](../../src/delivery/file-planner.ts) through Core stdin. Use the scope worker's model and reasoning settings. Validate the response and repeat preflight after inference. Return the preflight fields plus `reason` (1–1000 characters) and `added` (proposed paths absent from the base). No receipt or delivery records the proposal. A lost reply requires a new explicit request, which can incur another charge. Never replay a suggestion automatically.

[Preflight](../../src/panel/preflight.ts) is a read through the private request channel. It validates project identity and returns normalized paths, project ID, base, revision, generation and either an authentication mode or the next three UTC occurrences. No receipt, worktree, schedule or delivery is created. Start and schedule require their own requests.

When discovery is available, `panel improve` includes `improve.monitor` with the active revision, evaluator, threshold, reviewed task count and labeled task count. Count each logical task once using its latest reviewed first candidate for this revision and evaluator. The labeled count requires a known outcome and usable score. This aggregate includes all task types. Discovery still uses the most recent 100 eligible tasks per type. Neither count changes replay eligibility.

The panel and JSON CLI share the same approval and undo requests. Read `improve list` for the exact version 1 envelope in each eligible item's `approval` field. Read `improve history` for the current `undo` envelope. Supply those records unchanged to `node src/cli.ts json`. The trusted local account supplies the actor.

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

## DATA-3 Evidence lifecycle

Write artifacts to private temporary files, verify hashes and rename atomically before publishing references. After interruption, collect only confirmed unreferenced files. Missing evidence blocks approval and replay. Keep retained metadata visible with an unavailable marker.

Default to redacted excerpts and structured results. Disable raw terminal capture by default. Exclude secrets from events, arguments and exported diagnostics. Preserve the exact local candidate in protected storage. Mark evidence unsuitable for sharing if safe redaction loses meaning.

Keep evidence until explicit owner cleanup in the local prototype. Preview affected runs and preserve active inputs, rollback revisions and pending comparisons. Record deletion events without duplicating removed content. Back up the database and referenced artifacts together before migrations. Refuse newer schemas and test restoration against a temporary store.

Schema 9 adds checkout identities and opt-in counts, machine capacity, schedules, UTC occurrence receipts, destination permissions and cached metadata. Schema 10 records the baseline, candidate, discovery source and evidence for generated changes. Existing histories retain their IDs. A checkout first seen before schema 9 records its Git marker identity on its next open.

| Panel command | Additional fields |
| --- | --- |
| `counts` | `value` set to `on` or `off` for this project |
| `rebind` | `value` set to the previous project ID in a moved checkout |
| `schedule` | `key`, `operation`, `spec`, `revision` and `generation`. Use a null spec to pause or enable an existing schedule. |

Read `panel projects` for local project metadata, shared count summaries, the current project's schedules and cached destinations. [Operations](../operations.md) covers enrollment, installation and recovery.


Schema 11 stores one saved draft per project with its immutable source, token and edited text. It extends revision events with manual changes and restorations. The migration preserves event order, digests, append-only triggers and generation uniqueness. Draft contents stay in SQLite. The source and activation objects use the existing revision backup rules.
