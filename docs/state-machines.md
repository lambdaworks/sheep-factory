# State machines

This file lists the state machines that decide what Sheep Factory may do next, including those kept only in code. Each table names the function that makes the transition. Update a table and its invariants in the same change as the code. Record a reachable bad state under [open findings](#open-findings) until it is fixed.

## Delivery run

Entity: `deliveries.state` with `version`. The latest full snapshot is in `delivery_events`. A snapshot also holds `stage`, `job` (claimed, then `address`, then `cancelSent`) and `gate`.

| From | To | Trigger | Code |
| --- | --- | --- | --- |
| none | running (scope, attempt 1) | Owner starts a run while the project and machine have a working slot | `create`, `src/delivery/intake.ts` |
| none | queued | Owner starts a run while either limit is reached | `create` |
| queued | running | A slot frees up and the run is oldest in its project queue | `admit`, `src/delivery/queue.ts` |
| queued | failed | The worktree can’t be created on admission | `admit` |
| queued | canceled | Owner cancels before it starts | `requestCancel`, `src/delivery/transitions.ts` |
| running | running, job claimed | Coordinator prepares the next stage | `prepare`, `src/delivery/stages.ts` via `drive` |
| running | running, next stage, job cleared | Verified result consumed | `consume`, `src/delivery/stages.ts` |
| running | inspection | Route conflict, isolation or credential lost, Core unavailable, no unique terminal, blocked worker, unconfirmed wait, unknown Core state | `consume`, `drive`, `src/delivery/engine.ts` |
| running | failed | Prepare error, unsuccessful exit, invalid evidence | `drive` |
| running | await_owner | Review consumed, gate opened | `openGate`, `src/delivery/records.ts` |
| running | await_gate | A stage question needs the owner's answer | `nextGate`, `src/delivery/gates.ts` |
| await_gate | running, await_gate, await_owner or inspection | Owner answer bound to the question and its evidence | `answerGate`, then `nextGate` |
| running | inspection | No route matched, or the route limit was reached. Resume is refused | `follow`, `src/delivery/blueprint.ts` |
| running or await_gate | reported | A targeted worker or stage finished its read-only report | `nextGate` |
| running, await_gate or inspection | canceling | Cancel with a claimed job | `requestCancel`, `src/delivery/transitions.ts` |
| running, await_gate or inspection | canceled | Cancel without a job | `requestCancel` |
| inspection | running | Resume or any drive, unless routing is blocked | `resume` |
| canceling | canceled | Core reports the terminal finished | `drive` |
| inspection or canceling | canceled | Owner closes the attempt with a reason after Core shows no live worker | `close`, `src/delivery/engine.ts` |
| await_owner | discarded, accepting, exhausted, running (attempt + 1) | Owner decision bound to the gate | `decide`, `src/delivery/decision.ts` |
| exhausted | discarded | Owner discard | `decide` |
| accepting | accepted | Branch published | `finishAcceptance`, `src/delivery/decision.ts` |
| accepting | await_owner | Branch could not be published. The gate stays open | `finishAcceptance` |

Terminal states: reported, accepted, discarded, failed and canceled. `clean` only sets `cleaned` on a terminal run. `dismiss` sets `dismissed` on a failed or canceled run without changing its state. It removes a clean worktree and keeps one with changes.

Invariants:

- Every state write goes through `save` with `UPDATE … WHERE version=?` and refuses a stale version. `update` re-checks the version inside one `BEGIN IMMEDIATE` transaction.
- Multiple deliveries can await review in one project. [Queue limits](adr/0063-run-queue.md) apply to working runs.
- A claim is committed before `core.launch`. An ambiguous launch is resolved by the execution labels, never by launching again.
- `close` records `closed.actor`, `closed.reason` and `closed.at`. It refuses while Core lists a live terminal for the job or cannot be reached.
- Evidence is keyed by attempt and stage. A stage that runs again in the same attempt, such as scope after a route conflict, replaces its evidence digest before a gate exists.
- Acceptance reserves `herdr/<worktree-name>` or a numbered variant. A branch named `herdr` blocks the entire namespace. If another writer takes the reserved name before Git creates the branch, the same gate reopens. Accepting again selects an available name.
- `finishAcceptance` only acts on `accepting`. A replay after acceptance returns the run unchanged.
- Applying and freezing a build change the worktree inside the consume transaction. A failure restores the worktree to `workHead`. After a crash before commit, a retry discards leftovers only when they match the build's own edits exactly. Other edits are kept for inspection.

## Runtime fixture run

Entity: `runs.state`, `executions.outcome`, `events` and `leases` (generation, owner, pid, expiry) in `src/storage/store.ts`.

| From | To | Trigger | Code |
| --- | --- | --- | --- |
| none | pending (queued) | `begin` | `store.begin` |
| pending | canceled | Cancel before dispatch | `store.begin` |
| pending | needs_inspection | Dispatch blocked | `store.begin` |
| pending | pending, claimed with lease | Claim | `store.begin` |
| pending or needs_inspection | completed, failed, canceled, blocked, needs_inspection | Reconciled outcome | `recover`, `src/runtime/recover.ts`, then `store.finish` |

Terminal states: completed, failed and canceled. `checkpoint` and `finish` are fenced by lease generation, owner and expiry. A blocked dispatch keeps `unclaimed`, because nothing launched. A later cancel closes it without contacting Core.

## Delivery coordinator

Entity: `delivery_coordinators.pid`, which moves from NULL to a pid and back (`src/delivery/coordinator.ts`). `exclusive` claims it for any driver: the background coordinator and the CLI `resume`, `cancel`, `start`, `retry` and rework decisions. While another live process holds the claim, the CLI returns the current run, and a cancel only records the request for the owner to act on. Version checks still guard every write.

## Runner queue entry

Entity: `runner_queue` with `assignment`, `transmission`, `receipt` and `abandoned` (`src/machine/runner-queue.ts`).

| From | To | Guard |
| --- | --- | --- |
| none | queued | Unique request and run IDs, revision and HEAD checked |
| queued | assigned (`transmission='pending'`) | No assignment, no receipt, not abandoned |
| assigned | first send, then retry | Same assignment, no receipt, not abandoned. Committed before SSH |
| assigned, first or retry | started (receipt) | Same assignment, no receipt |
| assigned or first | queued (release) | Unsent, `start_refused` while still `first`, or durable `no_start` |
| queued or assigned | canceled | `canCancel` |
| first or retry | abandoned | `canAbandon` |

Terminal: a receipt or `abandoned=1`. The runner deduplicates sends by `attemptId`.

## Schedule and occurrence

Entities: `schedules.enabled` and `cursor`, and `occurrences.status` keyed by project, schedule and instant (`src/machine/schedules.ts`).

- A schedule is added paused. Enable, pause and disable change `enabled` and reset `cursor` only when the value changes. Authorizing sets `enabled=1` and `cursor=now`. A factory or automation change, activation or rebind disables it.
- An occurrence is inserted as `missed` (slot before the tick time), `coalesced` (one already pending) or `pending`. At most one is pending per schedule.
- `pending` moves to `stale`, `disabled`, `submitted`, `failed` or `claimed`. A delivery occurrence submits its run, which queues when no slot is free. A benchmark stays `pending` while no slot is free. `claimed` (benchmarks) records the running process in `occurrences.pid` and moves to `completed`, `failed` or the report state. A tick closes a claim whose process is gone: it cancels the unfinished plan and records `failed`, or keeps the result of a plan that finished.
- The cursor follows the clock. When the clock moves back past the cursor, the tick resets it. Occurrence keys stop a slot from running twice.
- A tick claims every enabled schedule at the same time before it runs any claimed benchmark. A long benchmark cannot turn later slots into misses.
- The tick re-wakes submitted runs that are still active, which covers a crash between commit and wake.

## Custom event triggers

Entities: `event_grants`, `event_intake` and `event_deliveries` (`src/machine/events.ts`, `src/machine/events.sql`).

- A grant binds one trigger to the review digest of its checkout, revision, generation and task. Authorize writes it. Pause, activation, rebind and backup restore delete it and reject pending deliveries in the same transaction.
- Intake reserves a delivery ID once per project in the routing transaction. A dry run never reserves. A reused ID with a different event is refused. A retry of the same event records a `duplicate` row.
- A verified GitHub request uses the same intake with a delivery ID derived from its body digest. `webhook_receipts` binds the sender's delivery ID to it. A request that fails verification, a ping, an unsupported event and a dry run write nothing.
- Routing submits at most one run per automation. Overlapping triggers in one automation are alternatives, and an authorized one wins. The CLI dry run marks the trigger each automation would use as `routed`, and the Desktop test preview treats sibling triggers the same way.
- A delivery moves from `pending` to `dispatched` or `rejected`. It stays `pending` while the slot is busy and while Core, credentials or worker isolation are unavailable, so a transient failure never spends its delivery ID. A changed grant or review and any other admission error rejects it.
- When a pending delivery starts its run, duplicates received while it waited link to that run.
- A tick drains pending deliveries before schedules. An event failure never stops the schedule tick.

## Factory revisions and activation

| Machine | States and transitions | Invariant |
| --- | --- | --- |
| Draft | One `factory_drafts` row per project. `saveDraft` checks the token and writes a new one. `discardDraft` removes it | Every writer runs inside a receipt transaction, so the token check and write are serialized |
| Checkout | `factory_checkout` holds `saved`, `unactivated` and `decision`. Save only sets `unactivated`, and for an approval also `decision`. Activation clears both | `unactivated=0` means `saved` is the active revision. A saved decision is cleared when any decision is recorded for it or the generation changes. A JSON decision is refused only while the saved decision's files are on disk |
| Binding | `switchRevision` moves `(revision, generation)` to `(candidate, generation+1)` with a compare-and-swap. Approve, undo, manual and restore record a `revision_events` row | Generation only grows. One final decision per proposal. Grants, schedules and pending events retire in the same transaction |
| Save journal | `save-<project>` is written before the checkout changes. The receipt commits the save. `recoverSave` keeps a committed save or restores only its own files | The panel bridge, snapshot and the `factory import`, `bind` and `status` commands recover before reading the checkout. Starter publication recovers the same way |

## Experiments and proposals

- A benchmark is derived from `benchmark_events`: a plan, then trials, then `finish` (`complete` or `budget`) or `cancel`. The plan is frozen in one transaction and pins both revisions, digests and the holdout. A trial already running when the cancel arrives is still recorded.
- Each experiment has its own decision key, the digest of its plan digest and experiment ID. A rerun that freezes an identical plan can still be approved or rejected. Decisions recorded before decision keys keep matching by plan digest and experiment ID.
- A threshold proposal moves from draft through comparisons to rejected or approved. Approval replays the comparison under the writer lock and requires the current revision and generation.
- A stop signal during a schedule tick cancels the running benchmark, records the remaining claimed benchmarks as failed without starting them and exits with status 130.

## Project binding and capacity

- A project is keyed by `(machine, root)` plus the `.git` identity in `project_settings`. The machine is the name stored in `machine_identity` when the store was first used (`machineName`, `src/projects/machine.ts`), so a host rename does not split a project. `registerProject` raises `stale` when the identity changes. `manage rebind` moves history in one transaction and refuses while work is active.
- Capacity has no slot table. It counts non-terminal deliveries per machine inside the admitting transaction, so a failed or canceled run cannot leak a slot. Owner gates hold a slot by design.

## Desktop controller

State lives on `this.state` in `mod/main.js`. A project switch replaces the whole object.

| Machine | States and transitions | Invariant |
| --- | --- | --- |
| Refresh | `refresh` sets `pending` for a mutation, `loading` for a foreground read and `polling` for a background read, and bumps `epoch`. `finally` clears them only for the current epoch | Every change to the page cache key goes through `refresh`. A late reply from an older epoch is dropped |
| Page cache | `recall` on a foreground non-mutation refresh, `remember` after a snapshot. Keyed by page and binding. A recalled run detail is marked `cached` until a read succeeds or fails | A binding change never shows another binding's data. Once a read fails, the shown detail counts as reviewed, so a later change to it is reported |
| Factory editor | Source when `factoryEdit.visual` is null, Visual otherwise. Source to Visual reuses the form when `formKey` matches the edits, or validates. `validating` locks the editor only | A reply applies only while the same state, draft and `editing` are live |
| Preview | `startPreview` sets `visual.preview`. Apply sends a validation marked `fromPreview`. Cancel and Escape clear the preview | A reply marked `fromPreview` is dropped once its preview is gone |
| Reopen | `openEditor` during a validation records `factoryEdit.reopen`. `validate` opens the editor when the reply settles and the editor is closed | A click on Edit is never lost to an in-flight validation |
| Bridge spare | `directory()` takes and clears the spare synchronously. `send` refills it | Two sends never share a request directory |

## Open findings

None.
