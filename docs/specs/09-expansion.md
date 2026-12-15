# Projects, schedules and remote execution

[Documentation](../README.md) · [ADR 0001](../adr/0001-desktop.md) · [ADR 0005](../adr/0005-trust.md) · [ADR 0010](../adr/0010-expansion.md)

These capabilities follow the local improvement loop. They stay disabled until their own acceptance tests pass.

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

Start with a machine-local schedule and the same validated create-run command as manual intake. Reuse Herdr Automations scheduling behavior where compatible. Keep this adapter separate from upstream automation support. Save paused with project, time zone, schedule, task template and budget. Preview the next occurrences. Require explicit enablement.

Use a unique schedule ID and scheduled UTC instant as the receipt key. Skip missed occurrences after downtime and record the skip. Skip a nonexistent local time and run once at the earlier instant for a repeated local time. If a writer is busy, retain at most one pending occurrence per schedule. Record coalesced occurrences. Disabling a schedule prevents future dispatch and cancels its unstarted requests. Active jobs require separate cancellation.

## EXT-3 Remote execution

Require explicit enrollment, authenticated machine identity, compatible bridge version, capabilities and an existing remote project binding. Send structured commands over the trusted machine connection. Keep raw artifacts, secrets, jobs and approval records on that machine. Display machine identity on every decision. Authorize the owner at the destination.

On disconnection keep the last snapshot read-only. Reconcile by original machine and request ID after reconnect. A request with unknown delivery cannot fall back to local execution. Block mutations if identity or protocol changes. Removing a binding leaves remote jobs intact.

## Deferred scope

Automatic merges, public webhooks, unrestricted external tasks, cross-machine failover and distributed policy updates require new decisions. Additional coding agents must pass the [runtime contract](02-runtime.md) and capability tests before selection.
