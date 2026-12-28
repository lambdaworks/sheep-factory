# Projects, schedules and remote execution

[Documentation](../README.md) · [ADR 0001](../adr/0001-desktop.md) · [ADR 0005](../adr/0005-trust.md) · [ADR 0010](../adr/0010-expansion.md)

Project separation is active. Schedules, count sharing and destination grants require explicit owner action.

[ADR 0039](../adr/0039-remote-control.md) and [Iteration 36](../plans/36-remote-control.md) cover per-project checkout mappings to Herdr machines and remote work in Desktop.

```mermaid
flowchart LR
    Mod[Desktop project selector] --> Local[Local bridge]
    Mod --> Remote[Enrolled machine bridge]
    Local --> A[Project A store scope]
    Local --> B[Project B store scope]
    Remote --> C[Remote project scope]
    Timer[Machine scheduler] --> Intake[Deduplicated intake]
    Intake --> A
    A --> Core[Local Core]
    B --> Core
    C --> Other[Remote Core]
```

## EXT-1 Multiple projects

Bind a stable project ID to machine identity, canonical repository root and factory selection. Detect aliases of an existing root. A moved folder requires explicit rebinding. Never infer identity from a display name. Partition approvals, artifacts, histories, active revisions and run budgets. Allow concurrent jobs in distinct projects within a machine limit. Preserve one writer per project.

An aggregate view can show opt-in counts grouped by project. A repeated issue across projects can suggest a shared pattern. Require independent evidence and activation in each project. Keep raw project content local.

## EXT-2 Scheduled intake

Start with a machine-local schedule and the same validated create-run command as manual intake. Reuse Herdr Automations scheduling behavior where compatible. Keep this adapter separate from upstream automation support. Save paused with project, time zone, schedule, task template and budget. Preview the next occurrences. Require explicit enablement. Each occurrence scopes the task independently. Stop an older Codex schedule with fixed file permissions as stale before dispatch and require a replacement schedule.

Use a unique schedule ID and scheduled UTC instant as the receipt key. Skip missed occurrences after downtime and record the skip. Skip a nonexistent local time and run once at the earlier instant for a repeated local time. If a writer is busy, retain at most one pending occurrence per schedule. Record coalesced occurrences. Disabling a schedule prevents future dispatch and cancels its unstarted requests. Active jobs require separate cancellation.

### Repository automation schedules

List each schedule from the active immutable factory, including disabled definitions. An explicit grant pins this checkout, factory generation, automation folder, trigger name and target. A stage grant also pins the selected accepted source run. The same numeric UTC evaluator drives the editor, schedule previews and scheduler. The schedule ID derives from the folder and trigger name, including an empty name for the unnamed trigger. Authorization starts after the current minute. A generation change pauses grants and invalidates pending work. Preserve submitted deliveries and occurrence history. See [supported expressions and conversion](../operations.md#repository-schedules).

### Local event intake

Accept a custom event from the local owner CLI. Bind a grant to the checkout, active generation, automation, trigger, reviewed task and target. For a direct stage also bind the selected source run. Treat the payload only as untrusted matching data. Commit the original delivery decision once per project and delivery ID, with at most one run per matching automation. A rejected or unmatched delivery cannot be replayed under a later grant. Queue eligible work when busy and verify the grant again before submission. Preserve the original run link for retries. See [ADR 0045](../adr/0045-local-events.md) and [commands](../operations.md#local-custom-events).

### GitHub webhook intake

Accept one HTTP request as an envelope from the local owner CLI. The [relay](../webhook-relay.md) is owned by the user and untrusted. Verify `X-Hub-Signature-256` over the exact body before parsing it or writing anything. Signatures do not cover headers, so the signed body must have the shape of the event named in the header. Derive the project delivery ID from the body digest. A replay under another delivery header is therefore a duplicate, and a delivery header reused with another body is refused. Store the sender's delivery ID for tracing. Match only the listed scalar fields and discard the rest. Trigger grants, admission and retries follow local event intake. See [ADR 0052](../adr/0052-github-webhooks.md) and [commands](../operations.md#github-webhooks).

## EXT-3 Remote execution

Require explicit enrollment, authenticated machine identity, compatible bridge version, capabilities and an existing remote project binding. Send structured commands over the trusted machine connection. Keep raw artifacts, secrets, jobs and approval records on that machine. Display machine identity on every decision. Authorize the owner at the destination.

On disconnection keep the last snapshot read-only. Reconcile by original machine and request ID after reconnect. A request with unknown delivery cannot fall back to local execution. Block mutations if identity or protocol changes. Removing a binding leaves remote jobs intact.

### Cached destination view

[Projects](01-product.md#ui-6-projects-and-keyboard-navigation) distinguishes local results from the last known remote state. Show the destination name, machine, age, snapshot timestamp, revision, base and recorded runs. A future timestamp prompts a clock check. Terminal addresses are plain text. The read-only view has no delivery or decision actions. Automatic updates reread the local cache. Only an explicit CLI request contacts the destination. A removed or replaced enrollment cannot silently change the target of an open snapshot.

### Project runners

Link a saved Herdr machine to an explicit remote checkout. A dedicated SSH alias addresses its authorized bridge. Automatic placement selects a linked runner with the pinned base and factory revision, the required adapter and free capacity. An explicit choice constrains placement to one enrollment. A queued request records its original project and controller store. The assignment is durable before launch, and an ambiguous launch is reconciled on that same host. The request becomes available for placement or cancellation again when it was never sent, when the first transmission is refused before admission, or when the destination records a durable no-start receipt. A later placement uses a fresh attempt ID. A restored queue is read-only.

Use one checkout for the full run. The [execution adapter](02-runtime.md#runner-and-hook-requirements) checks every reachable worker against the same pinned base and revision. A machine sends one ordered result per worker. Missing or incomplete reports exclude that machine for policy-bound revisions. A machine with a complete passing report can queue when busy. An incompatible manual selection stays visible until the owner changes it. The destination checks requirements independently before starting.

Work refreshes enabled runners and shows their known status. Each refresh bounds the time spent checking and dispatching runners. Checks that do not fit in one refresh are prioritized on subsequent passes and retain their last observed status. Remote review and run control require a manage grant. Bounded evidence is read from the destination and approvals use its current gate, version and evidence digests. The destination owns the accepted branch and delivery ledger.

Desktop waits for an in-flight background refresh before accepting another refresh or remote launch from the panel. An unavailable remote selection stays selected until the owner chooses a new target. Bridge command errors include a bounded, structured reason. A command error does not serve as a no-start receipt.

The owner can stop retrying an unresolved start after acknowledging that a delivery may still be running. This leaves the assignment and attempt identity in the queue ledger. A known running delivery can be canceled on its runner with a manage grant.

## Deferred scope

Automatic merges, a hosted webhook relay, unrestricted external tasks, cross-machine failover and distributed policy updates require new decisions. Additional coding agents must pass the [runtime contract](02-runtime.md) and capability tests before selection.

## Implemented local contract

[ADR 0012](../adr/0012-machine.md) records the limits and threat review. [Operations](../operations.md) covers the commands.

- The project switcher lists bound roots on the current machine and the current checkout. The project ID survives an explicit move when the original root is absent and the Git marker is unchanged. A new root with existing history cannot absorb another project's history. Rebinding pauses schedules and revokes grants.
- Only working runs count toward capacity. The default is 2 per project and 4 per machine, each 1–32 or Unlimited. A run waiting for the owner takes no slot. Runs without a slot wait in the project queue and start in order. SQLite serializes admission. See [ADR 0063](../adr/0063-run-queue.md).
- Project counts are private by default. For shared patterns the last 100 distinct production tasks with a first owner decision on each active revision contribute. The same fixed category must reach ten confirmed defects in each of at least two opted-in projects. Only categories and counts cross the project boundary.
- Schedules support one daily time in an IANA zone. A launch agent calls `schedule tick PROJECT_ID` every 30 seconds. A tick only admits the current UTC minute and one previously pending occurrence per schedule. A changed generation pauses that schedule. The scheduled task uses the same delivery validation and receipt transaction as Desktop. Coordinator wake follows commit. Scheduled offline comparisons retain the suite's budgets. Inspect a stranded benchmark claim by its experiment ID before starting another experiment.

```mermaid
stateDiagram-v2
    [*] --> Paused
    Paused --> Enabled: Owner enables
    Enabled --> Missed: Earlier minute
    Enabled --> Pending: Due
    Pending --> Coalesced: Another occurrence while busy
    Pending --> Submitted: Slot and current generation
    Pending --> Failed: Invalid launch
    Pending --> Paused: Generation changed or owner disables
    Submitted --> Observed: Wake or recover
```

## Remote bridge verification

The bridge uses the destination's authenticated owner account. Grant read access before enrollment. A new grant rotates the identity. Strict SSH host checking, protocol version 1, the destination project ID and the matching enrollment identity are required. A read grant returns only status. Start requires an explicit destination grant and the same versioned panel payload used locally. The local cache contains machine and binding metadata plus up to 100 run summaries. The panel presents cached terminal addresses as destination-only text. Approval, raw evidence and terminal attachment stay on the destination.

```mermaid
sequenceDiagram
    participant Client
    participant SSH as Owner SSH connection
    participant Host as Destination CLI
    Client->>SSH: Pinned project, identity and request ID
    SSH->>Host: Structured input to fixed command
    Host->>Host: Verify permission and commit once
    Host--xClient: Reply lost
    Client->>Client: Keep read-only cached status
    Client->>SSH: Retry the identical request
    SSH->>Host: Same identity and request ID
    Host-->>Client: Original receipt and current status
```

The [two-machine verification](../plans/12-remote.md) covers live observation across two independent SSH sessions, a lost start reply, stale status during review and grant revocation. The test uses a private bridge executable outside the login PATH. The normal client invokes the installed command by name.
