# Product and panel

[Documentation](../README.md) · [ADR 0001](../adr/0001-desktop.md) · [ADR 0006](../adr/0006-gates.md) · [ADR 0007](../adr/0007-shadow.md)

The first user is a developer who owns a trusted local Git project. They bring one bounded task, inspect a tested patch, and decide whether to keep it. A second workflow lets them change how future tasks run.

```mermaid
flowchart LR
    Project[Detect local checkout] -->|Bound| Work
    Project -->|Unconfigured| Setup
    Project -->|Saved but unbound| Factory
    Project --> Picker[Project switcher]
    Picker -->|Choose another checkout| Project
    Work --> Needs[Needs you]
    Work --> Runs[All runs]
    Work --> Schedules
    New[New run] --> Runs
    New -->|Save paused| Schedules
    Needs --> Patch[Review patch or inspect delivery]
    Needs --> Change[Review exact comparison]
    Improve --> Suggestions
    Improve --> Experiments
    Improve --> Quality
    Suggestions -->|Eligible| Needs
    Experiments -->|Eligible| Needs
    Factory --> Visual
    Factory --> YAML[Read pinned factory.yaml]
    Factory --> History
    Change -->|Approve or reject| History
    Patch -->|Record outcome| Quality
```

## UI-1 Project and intake

Resolve the focused local terminal in the active tab, then the focused pane, then the space folder. Use the enclosing Git root and project ID returned by the CLI. A remote space or an empty location cannot select a local project. Opening a checkout requires no confirmation. Switching spaces never redirects an existing request.

An unconfigured checkout opens [initial setup](../adr/0011-setup.md) directly. Hide the navigation for configured projects during setup. Keep saved offline benchmarks accessible. A saved but unbound revision opens in Factory for review. Only **Bind revision** enables the first run. Preserve form inputs on validation errors and clear drafts across checkout changes. See [ADR 0020](../adr/0020-context.md).

```mermaid
flowchart TD
    Open[Open unbound checkout] --> Saved{Saved revision?}
    Saved -->|Yes| Review[Review in Visual]
    Saved -->|No| Setup[Initial setup]
    Setup -->|Preview setup| Starter[Configure Node starter]
    Setup -->|Import| Folder[Select factory folder]
    Starter --> Validate[Validate and save revision]
    Folder --> Validate
    Validate --> Review
    Setup -->|Try demo| Demo[Compare synthetic reviews]
    Demo -->|Return to setup| Setup
    Review -->|Bind revision| Bound[Enable New run and production discovery]
```

The starter previews the stages, factory name and model. Validate those values, the positive attempt count and the 0–10 threshold before saving. The owner must still inspect and bind the saved revision.

[**New run**](../images/20-automatic.png) asks what should change and how to verify it. For example, enter “Fix duplicate reminders on retry” and “Two saves with the same request ID create one reminder.” Keep file permissions, task type, optional bug ID and per-stage seconds under **Advanced settings**.

Default Codex drafts to **Automatic**. Before **Suggest files**, explain possible charges and what leaves the machine. Only this explicit action requests a proposal. Show the [reason and exact paths](../images/20-proposal.png), marking new files. **Edit files** or going back from the proposal opens **Restricted** with those paths filled in. Keep manual selection available after a failed proposal.

In **Restricted**, offer the native picker, typed paths and an editable regression test suggestion. Keep the picker inside the selected checkout. Reject ambiguous names, duplicates, unsafe paths and drafts missing a new regression test. The reminders demo uses its fixed paths.

```mermaid
flowchart TD
    Draft[Task and acceptance] --> Mode{File permissions}
    Mode -->|Automatic| Suggest[Suggest files with Codex]
    Mode -->|Restricted| Pick[Pick or type exact paths]
    Suggest -->|Invalid or stale| Draft
    Suggest --> Check[Validate files and launch settings locally]
    Pick -->|Review| Check
    Check -->|Invalid| Draft
    Check -->|Once| Run[Review files, base, workers and checks]
    Check -->|Daily| Calendar[Review files and next three UTC times]
    Run -->|Start delivery| Launch[Revalidate and submit]
    Calendar -->|Save paused schedule| Saved[Reuse approved paths on each occurrence]
    Run -->|Edit files| Pick
    Calendar -->|Edit files| Pick
```

Keep the primary action visible while scrolling. Disable duplicate submissions. A project change clears the draft. Review runs local checks without queuing work, saving a schedule or making a further model request. A daily proposal requires a signed-in planner. A manual daily preview works offline. See [ADR 0021](../adr/0021-file-permissions.md).

## UI-2 Views

The header shows the local checkout name, dirty status and active revision. The project switcher exposes the full path, host, capacity, optional delivery counts, move recovery and cached remote status. New run is a separate header action for a bound project. A saved unbound factory offers Setup options.

| Destination | Sections | What the owner can do |
| --- | --- | --- |
| Work | Overview, All runs, Schedules | Review decisions, inspect activity and retained branches, enable or pause recurring work |
| Factory | Visual, YAML, History | Inspect workers, skills and source files, validate imports, follow approved changes and undo the latest eligible activation |
| Improve | Suggestions, Experiments, Quality | Inspect production cases, compare thresholds, review builder changes and explore metrics |

[ADR 0014](../adr/0014-work.md) defines one project-scoped count for Work and **Needs you**. Show inspections, patch reviews and exhausted deliveries, oldest first within each priority. Then show each eligible, undecided threshold or benchmark comparison. Drafts, rejected changes, stale generations, cached remote results and synthetic examples do not contribute. If improvement evidence cannot be verified, show an unknown count and keep delivery rows accessible.

Keep other active deliveries in **In progress**. Show the three most recently updated terminal deliveries in **Recent runs**. **All runs** preserves the complete timeline list. A schedule summary links to **Schedules** when schedules exist. Opening a scheduled delivery or a proposal's supporting case preserves the originating view. Back and ⌘[ return there. A change opened from Work must still match the listed comparison before exposing its decision controls.

Hide actions until their iteration exists. A view with no data explains what creates its first record. Display unavailable costs as "Unknown". Show status in text. Keep destructive actions distinct and keyboard accessible. Restore focus to the originating row after a detail view closes.

## UI-3 Decisions and reconnect

The run view shows the pinned revision, task, acceptance case, attempt and status. During delivery show scope, build, regression, suite and review progress. A terminal link requires a matching address and execution label both when rendered and when opened. Preserve recorded events if that terminal disappears.

Keep the owner actions outside the scrollable evidence area. Summarize the regression on the base commit, candidate suite and blocking findings. A failed regression on the original code is the expected reproduction. Keep blocking findings visible while reviewing files.

| Section | Evidence |
| --- | --- |
| Patch | File names, additions, removals and new tests. Show one expanded file at a time and preserve the full raw diff. |
| Checks & review | Independent findings, check commands, exit codes, runtime and read-only logs. |
| Decisions | Earlier dispositions, reasons, available evidence and scores released after a decision. Hide current review controls here. |
| Timeline & details | Run ID, base commit, pinned revision, candidate and evidence digests, allowed paths and recorded events. |

```mermaid
flowchart TD
    Live[Stage progress] --> Review[Current patch]
    Review <-->|Inspect logs| Checks[Checks and review]
    Review <-->|Return to current patch| History[Prior decisions]
    Review -->|Request rework or discard| Form[Reason and category]
    Form -->|Back| Review
    Form -->|Rework within budget| Live
    Form -->|At limit| Exhausted[Discard only]
    Form -->|Discard| Closed[Discarded]
    Review -->|Accept locally| Branch[Retained branch]
    Form -->|Gate changed| Reload[Clear feedback and inspect new evidence]
```

Require a reason for rework or discard. Keep the shadow score hidden until the owner decides. Support an optional acceptance note from Checks & review. Preserve feedback on a refresh of the same gate. Clear it when the gate, version, candidate or evidence changes. Show the local branch after acceptance. No action here pushes or merges. See [ADR 0016](../adr/0016-run-review.md).

On reconnect, load a fresh snapshot before enabling decisions. A stale action shows what changed and requires a fresh choice. A missing terminal leaves the timeline accessible. Show the last refresh time on disconnect and disable writes. The panel can close without canceling work.

## UI-4 Improve

Show ready reviews first in **Suggestions**. Include open investigations, active experiments, production monitoring, discovery and prior decisions. A single false positive can start a manual investigation. A builder suggestion can link to an experiment on the same suite and current base that appended the same instruction. This link indicates a matching edit and does not establish which suggestion produced it.

**Experiments** groups running, completed and canceled comparisons. A threshold proposal has one entry with selectable replay history. A builder experiment shows paired hidden test outcomes and any check regressions. Show the complete before and after text for edits that cannot be summarized as one appended instruction. Keep full text available for every edit.

```mermaid
flowchart TD
    S[Suggestions] --> D[Discovery evidence]
    D --> T[Draft and compare later cases]
    D --> B[Run offline builder benchmark via CLI]
    T --> E[Experiments]
    B --> E
    S --> C[Change and paired results]
    E --> C
    W[Work] --> C
    C -->|View quality| Q[Filtered production report]
    Q -->|Inspect contributing run| R[Run detail]
    R -->|Back| Q
    Q -->|Back| C
    C -->|Reject with reason| H[Decision history]
    C -->|Approve eligible comparison| A[New revision for future runs]
    A --> F[Production follow-up]
    F --> H
```

Keep the current comparison selected when returning from Quality. Show approval only on the latest eligible comparison listed in Work. Hide owner actions while reading earlier replays. Clear the rejection draft if the comparison changes. Show decided items with the owner, reason when rejected and production follow-up when approved. See [ADR 0017](../adr/0017-change-review.md).

## UI-5 Factory

Open **Visual** on the active factory or the latest stored snapshot when unbound. A newly imported revision opens as a preview. Show availability errors, attempts, check commands, threshold and the owner requirement above the stage selector. Retain the configured stage and worker names alongside the delivery roles.

```mermaid
flowchart TD
    Factory --> Visual
    Factory --> YAML[Read pinned factory.yaml]
    Factory --> History
    History -->|Inspect stored revision| Visual
    Visual --> Stage{Inspect}
    Stage -->|Scope, Build, Review| Worker[Worker, model, prompt and effective skills]
    Stage -->|Owner| Rules[Gate, routing and scoring]
    History -->|Files and details| Files[Revision hash, import folder and pinned files]
    Files -->|factory.yaml| YAML
    Worker --> Reader[Read-only source]
    Rules --> Reader
    Files --> Reader
    Reader -->|Back to selected stage| Visual
    Reader -->|Back to revision files| Files
    Visual -->|Validated and unbound| Bind[Bind revision]
    History -->|Latest eligible approval| Undo[Restore previous revision for future runs]
```

Select a stage in the diagram to inspect its worker, inputs, outputs, prompt and skills. Show the configured rework destination and final owner decision. **YAML** reads the selected revision’s pinned `factory.yaml` through the source reader. Check the checkout, revision and file path before rendering. Returning to Visual preserves the selected stage.

Show the independent checks in Build and Review. Distinguish a shared skill, a worker-only skill and an override. Visual links directly to stage files. The reader shows the exact file and selected revision. Returning preserves the stage or file list. A change of revision clears the reader. The project switcher shows the checkout path.

In **History**, each revision offers **Files & details**. Show its full digest, import directory when recorded and complete pinned file list. A generated revision may have no import directory. Opening YAML or Visual from this list keeps the selected revision.

**History** separates the active generation, other stored revisions and owner decisions. Show generation numbers for previously active revisions when recorded. An inspection leaves the active revision, future deliveries and existing runs unchanged. See [ADR 0018](../adr/0018-blueprint.md).

## UI-6 Projects and keyboard navigation

Open Projects above the current view. Focus the search input. Match case-insensitive substrings in local paths, destination names, machines and SSH aliases. List the current checkout first, then previously visited projects, other available projects and unavailable checkouts. Keep full paths visible for duplicate names. A nonempty search with exactly one match supports Enter. Preserve the query when returning from a remote snapshot.

```mermaid
flowchart TD
    Local[Local checkout] -->|Open Projects| Search[Search projects and machines]
    Search -->|Back| Local
    Search -->|Local match| Load[Read checkout and verify project ID]
    Load -->|Identity changed| Stop[Stop and show recovery]
    Load -->|Identity matches| Open[Open checkout]
    Open -->|Bound| Restore[Restore matching view from fresh data]
    Open -->|Unbound| Setup[Set up or bind a revision]
    Search -->|Remote match| Cache[Read-only cached summary]
    Cache -->|Read local cache automatically| Cache
    Cache -->|Back to results| Search
```

Keep drafts, evidence and action forms scoped to the checkout. Closing the picker without switching preserves a draft. Switching to another checkout clears it. Reopening a selected checkout within the same panel restores its previous section. Fall back to the section if a selected run is gone. Restore a Visual stage only for the same revision. A changed gate always opens a fresh review. [ADR 0019](../adr/0019-project-navigation.md) defines what the panel remembers.

| Shortcut | Action |
| --- | --- |
| ⌘K | Open Projects or step back within it |
| ⌥⌘1, ⌥⌘2, ⌥⌘3 | Work, Factory, Improve |
| ⇧⌘N | New run or initial setup |
| Esc, ⌥⌘B | Back when a return target exists |
| ⌘R | Refresh the current view or reload the local directory cache |

Check the Herdr context every 500 ms. When idle between requests, check data after 2.2 seconds with an active delivery or 12 seconds otherwise. Retry on failure. Keep the last successful timestamp and status visible only on disconnect. Leave ⌘R available for an immediate check.

Show the shortcut guide through **Keys**. Keep keyboard navigation local to the focused panel. Preserve the original run or comparison row focus on return to Work. Closing Projects restores the project button. No shortcut submits a delivery, enables a schedule or approves a change.

## Native panel

[Open the panel](../../README.md#install-the-desktop-panel) from the command palette. See the [setup](../images/19-setup.png), [visual workflow](../images/19-visual.png) and [YAML preview](../images/19-yaml.png). The earlier [Work screenshot](../images/13-work.png) shows a pending patch. The [feedback form](../images/15-feedback.png) shows the first attempt and the [review screenshot](../images/15-review.png) shows the second. Improve shows supporting cases, counterexamples, missing labels, the exact threshold diff, replay history and rejection reasons. Eligible comparisons offer **Approve for future runs**. The revision history shows the local owner, generation, previous revision, production outcomes and affected cases. Only the latest active approval offers undo. An unavailable rollback target shows its digest. Quality opens on production data for the current project. Switch to Demo for fixture evidence. The review form captures confirmed defects, scope changes and other reasons.

```mermaid
sequenceDiagram
    actor Owner
    participant Panel as Desktop overlay
    participant CLI as Project CLI
    participant DB as SQLite
    participant Coordinator
    participant Core
    Owner->>Panel: Review run and submit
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

Launch an [offline benchmark](../../README.md#compare-builder-behavior) in the project CLI. Improve → Experiments shows each experiment with its verdict, task outcomes, check regressions, paired pass rates, missing or mixed evidence and model cost. The owner can cancel a running experiment. Use `benchmark show ID` for the complete plan and ordered trial history. Review change shows both instruction texts, the offline environment, cost, tests and protocol. Approval requires an eligible report on the current generation. A rejection records its reason.
