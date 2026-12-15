# Product and panel

[Documentation](../README.md) · [ADR 0001](../adr/0001-desktop.md) · [ADR 0006](../adr/0006-gates.md) · [ADR 0007](../adr/0007-shadow.md)

The first user is a developer who owns a trusted local Git project. They bring one bounded task, inspect a tested patch, and decide whether to keep it. A second workflow lets them change how future tasks run.

```mermaid
flowchart LR
    Space[Herdr space] --> Project[Confirm project and factory]
    Project --> New[New run]
    New --> Runs[Runs]
    Runs --> View[Open live terminal]
    Runs --> Inbox[Inbox]
    Inbox --> Patch[Review patch]
    Patch -->|Rework| Runs
    Patch -->|Record outcome| Quality[Quality]
    Quality --> Improve[Improve]
    Improve -->|Review proposal| Inbox
    Project --> Blueprint[Blueprint]
    Blueprint --> New
```

## UI-1 Project and intake

The panel shows the machine, canonical Git root, selected factory revision and dirty working tree status. Suggest the focused space folder. Require an explicit binding before the first run. An empty or missing folder disables launch. Switching spaces never redirects an existing request.

**New run** requires a task description, task type and acceptance case. Show the base commit, worker roles, checks, allowed writes and attempt limit before submission. Disable duplicate submission while pending. Keep the draft on validation failure. The first example uses "Fix duplicate reminders on retry" and "Two saves with the same request ID create one reminder."

## UI-2 Views

| View | Primary content | Actions |
| --- | --- | --- |
| Inbox | Inspection requests, blocked jobs, patch decisions and eligible proposals, oldest first within priority | Inspect evidence, open terminal, decide |
| Runs | Stage, attempt, elapsed time, project, revision and status | Open timeline, cancel, inspect retained branch |
| Blueprint | Resolved graph, skill origins, effective workers and unsupported fields | Inspect source, validate, select an imported revision |
| Quality | Project, task type, time range, revision, coverage and outcome counts | Inspect numerator and denominator cases |
| Improve | Pattern, candidate diff, paired cases, regressions and cost | Compare, approve, reject, inspect history, undo |

Hide actions until their iteration exists. A view with no data explains what creates its first record. Display unavailable costs as "Unknown". Show status in text. Keep destructive actions distinct and keyboard accessible. Restore focus to the originating row after a detail view closes.

## UI-3 Decisions and reconnect

Show task intent, base, candidate digest, patch, check outputs and reviewer findings together. Keep the shadow score hidden through the decision. Require a reason for rework or discard. Show the local branch after acceptance. No action here pushes or merges.

On reconnect, load a fresh snapshot before enabling decisions. A stale action shows what changed and requires a fresh choice. A missing terminal leaves the timeline accessible. Show the last refresh time on disconnect and disable writes. The panel can close without canceling work.

## Acceptance

A user can submit the duplicate-reminder task, close the panel, reopen it, request rework and accept the second patch. The first decision remains visible. Only the second digest appears as accepted. A rejected factory proposal leaves the project revision unchanged.
