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
    Factory --> Visual[Visual]
    Factory --> YAML[YAML and Markdown]
    Factory --> History
    Change -->|Approve or reject| History
    Patch -->|Record outcome| Quality
```

## UI-1 Project and intake

Resolve the focused local terminal in the active tab, then the focused pane, then the space folder. Use the enclosing Git root and project ID returned by the CLI. A remote space or an empty location cannot select a local project. Opening a checkout requires no confirmation. Switching spaces never redirects an existing request.

An unconfigured checkout opens [initial setup](../adr/0011-setup.md) directly. Hide the navigation for configured projects during setup. Keep saved offline benchmarks accessible. A saved but unbound revision opens in Factory for review. The Basics, Workflow and Review steps share one draft. **Use this factory** enables the first run. See [ADR 0032](../adr/0032-setup-workflow.md). Preserve form inputs on validation errors and clear drafts across checkout changes. See [ADR 0020](../adr/0020-context.md).

```mermaid
flowchart TD
    Open[Open unbound checkout] --> Saved{Saved revision?}
    Saved -->|Yes| Review[Edit workflow]
    Saved -->|No| Setup[Basics]
    Setup -->|Edit workflow| Starter[Create Node starter]
    Setup -->|Import| Folder[Select factory folder]
    Starter --> Validate[Validate and save revision]
    Folder --> Validate
    Validate --> Review
    Setup -->|Try demo| Demo[Compare synthetic reviews]
    Demo -->|Return to setup| Setup
    Review -->|Back to basics| Basics[Edit draft defaults]
    Basics --> Review
    Review -->|Review setup| Confirm[Inspect workflow, settings and changes]
    Confirm -->|Back to workflow| Review
    Confirm -->|Use this factory| Bound[Enable New run and production discovery]
```

Basics shows the factory name, default model and thinking level. Validate those values, the positive attempt count and the 0–10 threshold before saving. The owner must still inspect and bind the saved revision.

[**New run**](../images/27-start-run.png) asks what should change and how to verify it. **Start run** submits those answers immediately with the active factory revision and Git base. Keep task type, optional bug ID, stage budget and launch settings under **Advanced settings**. The demo uses fixed task text.

Show model warnings and disclose the data sent to Codex and possible charges. Opening the draft and previewing a daily schedule never call a model. Keep the primary action visible while scrolling. Disable duplicate submissions, preserve inputs after validation failures and clear the draft on a project change. See [ADR 0028](../adr/0028-task-intake.md).

```mermaid
flowchart TD
    Draft[Task and acceptance] -->|Start run| Validate[Check project, revision, capacity and worker]
    Draft -->|Review schedule| Calendar[Preview next three UTC times]
    Calendar -->|Save paused schedule| Saved[Store task, timing and generation]
    Saved -->|Enabled and due| Validate
    Validate -->|Ready| Queue[Queue run]
    Queue --> Scope[Foreman scopes the task]
    Scope --> Build[Build and check patch]
    Build --> Review[Owner reviews patch]
```

## UI-2 Views

The header shows the local checkout name, dirty status and active revision. The project switcher exposes the full path, host, capacity, optional delivery counts, move recovery and cached remote status. New run is a separate header action for a bound project. A saved unbound factory offers Back to basics.

| Destination | Sections | What the owner can do |
| --- | --- | --- |
| Work | Overview, All runs, Schedules | Review decisions, inspect activity and retained branches, enable or pause recurring work |
| Factory | Visual, YAML, History | Inspect and edit factory files, validate drafts, review diffs and restore earlier revisions |
| Improve | Suggestions, Experiments, Quality | Inspect production cases, compare thresholds, review builder changes and explore metrics |

[ADR 0014](../adr/0014-work.md) defines one project-scoped count for Work and **Needs you**. Show inspections, patch reviews and exhausted deliveries, oldest first within each priority. Then show each eligible, undecided threshold or benchmark comparison. Drafts, rejected changes, stale generations, cached remote results and synthetic examples do not contribute. If improvement evidence cannot be verified, show an unknown count and keep delivery rows accessible.

Keep other active deliveries in **In progress**. Show the three most recently updated terminal deliveries in **Recent runs**. **All runs** preserves the complete timeline list. A schedule summary links to **Schedules** when schedules exist. Opening a scheduled delivery or a proposal's supporting case preserves the originating view. Back and ⌘[ return there. A change opened from Work must still match the listed comparison before exposing its decision controls.

Hide actions until their iteration exists. A view with no data explains what creates its first record. Display unavailable costs as "Unknown". Show status in text. Keep destructive actions distinct and keyboard accessible. Restore focus to the originating row after a detail view closes.

## UI-3 Decisions and reconnect

The run view shows the pinned revision, task, acceptance case, attempt and status. During delivery show scope, build, regression, suite and review progress. A terminal link requires a matching address and execution label both when rendered and when opened. Preserve recorded events if that terminal disappears.

Keep the owner actions outside the scrollable evidence area. Show any base comparison, candidate suite and blocking findings. Distinguish an empty suite from passed tests. A failed regression on the original code is the expected reproduction. Keep blocking findings visible while reviewing files. When a failed check or blocking finding prevents acceptance, show it in the footer and let the owner open **Checks & review** there.

| Section | Evidence |
| --- | --- |
| Patch | File names, additions, removals and new tests. Show one expanded file at a time and preserve the full raw diff. |
| Checks & review | Independent findings, check commands, exit codes, runtime and read-only logs. |
| Decisions | Earlier dispositions, reasons, available evidence and scores released after a decision. Hide current review controls here. |
| Timeline & details | Run ID, base commit, pinned revision, candidate and evidence digests and recorded events. |

Use one page scrollbar in **Patch** and **Checks & review**. Base and candidate logs expand to fit their recorded output and allow text selection. Put the **Full diff** and **Show by file** switch above the patch. Both views always show additions in green, removals in red and hunk ranges in blue. Keep the original signs visible. File headers and unchanged lines stay neutral. Show unrecognized patches as selectable text.

Use the same colors and signs for earlier attempts in **Decisions**, factory edits and restores, threshold proposals, and builder instruction or skill changes. In comparisons that show both complete versions, mark removed lines in **Before** and added lines in **After**. Keep logs, review comments and editable sources separate from the diff.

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

Open the [Workflow editor](../images/factory-workflow.png) directly on the active factory or during first setup. Resume the checkout’s private draft automatically. A later import opens as a preview. History retains read-only access to the exact pinned files.

```mermaid
flowchart TD
    Factory --> Visual[Visual]
    Visual <-->|Same draft| YAML[YAML and Markdown]
    Visual --> Save[Autosave and validate]
    YAML --> Save
    Save -->|Incomplete| Issue[Preserve input and show diagnostic]
    Issue --> Save
    Save -->|Valid| Draft[Private draft]
    Draft -->|Review changes| Diff[Review the full diff]
    Draft -->|Confirm discard| Visual
    Visual -->|Review setup| Setup[Review workflow and changes]
    Setup -->|Use this factory| Work
    Factory --> History
    History -->|Inspect| Read[Read-only revision and files]
    Read -->|Review import or restore| Diff
    Diff -->|Continue editing| Draft
    Diff -->|Bind, activate or restore| History
```

In the editor, keep **Visual** and **YAML** together on the right and **History** accessible. Show the ordered workflow, assigned workers, independent checks, owner decision and rework route. Use wrapping controls on narrow panels. The small + between worker stages previews an insertion. Cancel or Escape leaves the draft unchanged. Show confirmation and Undo after insertion. **View YAML changes** shows the validated workflow diff beside the source tree. **Edit file** opens the source editor. Keep this preview separate from activation review.

Selecting a stage opens its prompt and assignment. Configured workflows also show model, thinking and worker instructions inline. **Rework** shows the return route and attempt limit. **Edit worker** lists affected stages and opens Settings. **Edit skills** opens the same worker’s Skills tab. The picker shows compatible workers, current uses and **Create worker** where allowed. **Factory defaults** manages settings, imports and shared skills. **Decision** manages gate and scoring settings.

[**YAML**](../images/factory-files.png) and stage file links open the same draft. Switching from a stage to YAML selects its definition. A separate prompt file links back to its stage. Put `factory.yaml` first. Group the remaining files by stage prompts, worker instructions, shared skills, scoring rubrics and other files. List each worker’s skills directly beneath it. Hide empty groups. Show the full path above the editor and use the same group order in revision history. **Visual** returns to the selected stage. **Revert file** restores one file. Keep drafts scoped to the checkout. Show the starting revision and warn when it differs from the active revision.

Save and validate automatically after typing pauses. Save on navigation and allow **⌘S** to flush immediately. Keep the native input and selection on background replies. Serialize writes per draft. Ignore outdated diagnostics and retry an ambiguous save with the same receipt ID. On conflict preserve local input and offer to load the other saved copy. Recover incomplete input on reopen. Keep navigation, the mode switch, the file toolbar and the footer visible as the source or generated diff scrolls. Let a long file list scroll independently.

Mark each affected line once in a full-file overview along the editor’s right edge. Clicking a mark selects the source line. Show the active line number and source in red beside the correction, even when the line has scrolled out of view. Keep the full message and field available on hover. Previous and next cycle through every problem, including multiple missing fields on the same line. Clear marks after successful validation. Require correction before switching views or reviewing.

Show save status, **Discard** when there are edits and **Review changes** in the footer. Ask before discarding. During setup, show the saved status beside **Review setup**. Offer discard from Basics. Show each file name above its [full diff](../images/factory-diff.png) and scroll all changes with the page. A changed generation invalidates the review. Include schedule warnings and a way back to editing. Only an explicit owner action can change the binding. See [ADR 0026](../adr/0026-inline-factory-editing.md).

In **History**, each revision offers **Files & details**. Show its full digest, import directory when recorded and complete pinned file list. A generated revision may have no import directory. Opening factory.yaml or Workflow from this list keeps the selected revision.

**History** separates the active generation, other stored revisions and owner decisions. Show generation numbers for previously active revisions when recorded. An inspection leaves the active revision, future deliveries and existing runs unchanged. See [ADR 0018](../adr/0018-blueprint.md).

Show the effective model and thinking level on [one button](../images/model-thinking.png) for workers and factory defaults. Mark worker overrides with a dot and explain them on hover. The model and thinking controls inherit independently. **Use factory default** follows the factory model. Under **Thinking**, **Factory** follows the factory level. **Codex default** delegates the corresponding setting to Codex. Setup and the scorer choose only a model.

Keep the picker open when choosing a model for a worker or the factory. Offer the supported explicit levels and preserve the selected value even if it is incompatible. Display a [compatibility warning](../images/model-thinking-warning.png) in the picker and after it closes. Keep manual entry available during discovery and on failure. Persist changes through the existing draft autosave and review flow.

Show compatibility for the selected snapshot and for the exact candidate at review, including YAML edits, imports and restorations. Group identical warnings by stage. Distinguish missing Codex, unavailable metadata and custom IDs from confirmed catalog matches. See [CFG-6](04-factory.md#cfg-6-model-discovery-and-compatibility).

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

Keep drafts, evidence and action forms scoped to the checkout. Closing the picker without switching preserves a draft. Switching to another checkout clears it. Reopening a selected checkout within the same panel restores its previous section. Fall back to the section if a selected run is gone. Restore a Workflow stage only for the same revision. A changed gate always opens a fresh review. [ADR 0019](../adr/0019-project-navigation.md) defines what the panel remembers.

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
    Owner->>Panel: Start run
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
