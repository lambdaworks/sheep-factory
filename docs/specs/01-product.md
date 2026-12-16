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

After **Use this project**, an unbound checkout opens Improve for [initial setup](../adr/0011-setup.md) or Blueprint if a saved revision exists. Improve replaces production discovery with setup choices until binding. Keep saved offline benchmarks accessible. Show validation errors beside the current setup flow and preserve form inputs. Clear the draft when switching projects.

```mermaid
flowchart TD
    Confirm[Confirm unbound checkout] --> Saved{Saved revision?}
    Saved -->|Yes| Review[Review in Blueprint]
    Saved -->|No| Setup[Improve setup]
    Setup -->|Create factory| Starter[Configure Node starter]
    Setup -->|Import existing factory| Folder[Select factory folder]
    Starter --> Validate[Validate and save revision]
    Folder --> Validate
    Validate --> Review
    Setup -->|Try demo| Demo[Compare synthetic reviews]
    Demo -->|Return to setup| Setup
    Review -->|Bind revision| Bound[Enable New run and production discovery]
```

**New run** requires a task description, task type and acceptance case. Show the base commit, worker roles, checks, allowed writes and attempt limit before submission. Disable duplicate submission while pending. Keep the draft on validation failure. The first example uses "Fix duplicate reminders on retry" and "Two saves with the same request ID create one reminder."

## UI-2 Views

| View | Primary content | Actions |
| --- | --- | --- |
| Projects | Local roots, capacity, optional counts, schedules and remote cache | Switch, confirm, rebind, opt in, pause and enable |
| Inbox | Inspection requests, blocked jobs, patch decisions and eligible proposals, oldest first within priority | Inspect evidence, open terminal, decide |
| Runs | Stage, attempt, elapsed time, project, revision and status | Open timeline, cancel, inspect retained branch |
| Blueprint | Resolved graph, skill origins, effective workers and unsupported fields | Inspect source, validate, select an imported revision |
| Quality | Project, task type, time range, revision, coverage and outcome counts | Inspect numerator and denominator cases |
| Improve | Initial setup, then patterns, candidate diff, paired cases, regressions and cost | Create, import, try demo, compare, approve, reject, inspect history, undo |

Hide actions until their iteration exists. A view with no data explains what creates its first record. Display unavailable costs as "Unknown". Show status in text. Keep destructive actions distinct and keyboard accessible. Restore focus to the originating row after a detail view closes.

## UI-3 Decisions and reconnect

Show task intent, base, candidate digest, patch, check outputs and reviewer findings together. Keep the shadow score hidden through the decision. Require a reason for rework or discard. Show the local branch after acceptance. No action here pushes or merges.

On reconnect, load a fresh snapshot before enabling decisions. A stale action shows what changed and requires a fresh choice. A missing terminal leaves the timeline accessible. Show the last refresh time on disconnect and disable writes. The panel can close without canceling work.

## Native panel in iteration 09

[Open the panel](../../README.md#install-the-desktop-panel) from the command palette. The [review screenshot](../images/05-review.png) shows a second attempt. The overlay exposes Inbox, Runs, Blueprint, Quality, Improve and New run. Improve shows supporting cases, counterexamples, missing labels, the exact threshold diff, replay history and rejection reasons. Eligible comparisons offer **Approve for future runs**. The revision history shows the local owner, generation, previous revision, production outcomes and affected cases. Only the latest active approval offers undo. An unavailable rollback target shows its digest. Quality opens on production data for the current project. Switch to Demo for fixture evidence. The review form captures confirmed defects, scope changes and other reasons.

```mermaid
sequenceDiagram
    actor Owner
    participant Panel as Desktop overlay
    participant CLI as Project CLI
    participant DB as SQLite
    participant Coordinator
    participant Core
    Owner->>Panel: Confirm checkout and submit
    Panel->>CLI: Versioned request for this project
    CLI->>DB: Commit queued run and receipt
    CLI->>Coordinator: Wake
    CLI-->>Panel: Return run ID and version
    Owner->>Panel: Close overlay
    Coordinator->>Core: Dispatch and verify labeled stages
    Coordinator->>DB: Save evidence and open gate
    Owner->>Panel: Reopen in the same checkout
    Panel->>CLI: Refresh snapshot and timeline
    CLI-->>Panel: Diff, checks, findings and gate
    Owner->>Panel: Decide
    Panel->>CLI: Send version, gate ID and digests
    alt Current gate
        CLI->>DB: Record decision and receipt
    else Stale or conflicting request
        CLI-->>Panel: Explain conflict and refresh
    end
```

The panel pins the space, active tab and folder while a command is in flight. The CLI checks the canonical project identity, current base and selected revision before starting a delivery. After the initial binding, [approval and undo](08-revisions.md) control revision changes. Validation can import more revisions for inspection.

The coordinator can resume an interrupted launch by its original execution identity. A terminal link requires both its original address and execution label. Rework clears prior gate authority. A failed bridge call keeps the last successful snapshot visible and disables mutations until a successful refresh.

## Acceptance

A user can submit the duplicate-reminder task, close the panel, reopen it, request rework and accept the second patch. The first decision remains visible. Only the second digest appears as accepted. A rejected factory proposal leaves the project revision unchanged.

### Offline comparisons in Improve

Launch an [offline benchmark](../../README.md#compare-builder-behavior) in the project CLI. Improve shows each experiment with its verdict, task outcomes, check regressions, paired pass rates, missing or mixed evidence and model cost. The owner can cancel a running experiment. Use `benchmark show ID` for the complete plan and ordered trial history. Review change shows both instruction texts, the offline environment, cost, tests and protocol. Approval requires an eligible report on the current generation. A rejection records its reason.
