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

## DATA-3 Evidence lifecycle

Write artifacts to private temporary files, verify hashes and rename atomically before publishing references. After interruption, collect only confirmed unreferenced files. Missing evidence blocks approval and replay. Keep retained metadata visible with an unavailable marker.

Default to redacted excerpts and structured results. Disable raw terminal capture by default. Exclude secrets from events, arguments and exported diagnostics. Preserve the exact local candidate in protected storage. Mark evidence unsuitable for sharing if safe redaction loses meaning.

Keep evidence until explicit owner cleanup in the local prototype. Preview affected runs and preserve active inputs, rollback revisions and pending comparisons. Record deletion events without duplicating removed content. Back up the database and referenced artifacts together before migrations. Refuse newer schemas and test restoration against a temporary store.
