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
    Work --> Needs[Inbox]
    Work --> Runs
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
    Factory --> Workflow & Workers & Skills & Automations & Settings
    Workflow & Workers & Skills & Automations & Settings --> Editor[Visual or Source]
    Factory --> History
    Change -->|Approve or reject| History
    Patch -->|Record outcome| Quality
```

## UI-1 Project and intake

Resolve the focused local terminal in the active tab, then the focused pane, then the selected tab’s shared terminal directory. Hide the indicator for conflicting directories. Use the launch folder only when no terminal directory is available. Use the enclosing Git root and project ID returned by the CLI. A remote space or an empty location cannot select a local project. Opening a checkout requires no confirmation. Switching spaces never redirects an existing request.

An unconfigured checkout opens [initial setup](../adr/0011-setup.md) directly. Hide the navigation for configured projects during setup. Keep saved offline benchmarks accessible. A saved but unbound revision opens in Factory for review. The Basics, Workflow and Review steps share one draft. During setup, place the assigned worker, model and thinking level above the stage prompt and worker instructions. Share the same inputs with the worker inspector. **Create and use factory** writes the reviewed starter files. **Use this factory** binds an unchanged folder inside the checkout. For edits to that folder, show its path and full diff before **Save & activate**. Each route opens the same first-run Inbox. See [ADR 0032](../adr/0032-setup-workflow.md). Preserve form inputs on validation errors and clear drafts across checkout changes. See [ADR 0020](../adr/0020-context.md).

```mermaid
flowchart TD
    Open[Open unbound checkout] --> Saved{Saved revision?}
    Saved -->|Yes| Review[Edit workflow]
    Saved -->|No| Found{Repository factories?}
    Found -->|None| Setup[Basics]
    Found -->|Review a folder| Preview
    Found -->|Create new| Setup
    Setup -->|Set up workflow| Starter[Create Node starter]
    Setup -->|Import| Folder[Select factory folder]
    Starter --> Validate[Validate and save revision]
    Folder -->|Empty project folder| Setup
    Folder --> Preview[Preview validated files and checks]
    Preview -->|Edit workflow| Validate
    Preview -->|Open source| Source[Edit private draft in Source]
    Source -->|Executable| Review
    Preview -->|Back to setup| Setup
    Validate --> Review
    Review -->|Back to basics| Basics[Edit draft defaults]
    Basics --> Review
    Review -->|Review setup| Confirm[Inspect workflow, settings and changes]
    Confirm -->|Back to workflow| Review
    Confirm -->|Use this factory| Bound[Enable New run and production discovery]
    Confirm -->|Create and use factory| Write[Create reviewed files] --> Bound
```

Offer **Add factory…** in the space context menu of a supported personal layout for a local checkout with a commit and no factory indicator. Open or focus the selected space’s Factory tab. In **Projects** (⌘K), include eligible checkouts from open local spaces once per root. Show **Set up factory** on available projects without an active revision, including the current project. Enter on a single match performs the same action. Discovery alone must leave unregistered checkouts and their files untouched.

For active projects, **Remove factory…** in the Space menu or **Settings → Defaults → Danger zone** opens the same confirmation (F58–F61 and H13–H14). Start with disconnect selected. Deleting the listed files is a separate explicit choice. Block removal during active work or while a private draft needs a decision. Prevent deletion if files have changed. After confirmation, return to setup and hide the space indicator until reconnection. See [ADR 0059](../adr/0059-disconnect-factory.md).

First setup lists discovered definitions for explicit review. The owner chooses which definition to inspect and confirms activation separately. See [ADR 0041](../adr/0041-repository-factory.md).

Basics shows the factory name, default model, thinking level and starter destination. Choose the default `.factory/` or an empty folder in this checkout. Review shows the destination and file list before creation. See [ADR 0040](../adr/0040-starter-destination.md). Validate those values, the positive attempt count and the 0–10 threshold before saving. Show the selected folder, worker count, number of distinct stage prompt files and independent checks before importing. Allow warnings to continue. Distinguish invalid files, unresolved imports and unsupported capabilities. **Open source** uses the workflow editor with searchable **Switch file**. Keep Visual visible and locked along with review while blocked. Reserve inline error highlights for invalid files. Preserve the source folder and any existing private draft. Changing folders repeats validation. Returning from import preserves the Basics inputs. Synthetic replays are available in Improve after binding. The owner must still inspect and bind the saved revision.

[**New run**](../images/27-start-run.png) asks what should change and how to verify it. Both answers grow from 62 px to eight visible lines as text wraps or is pasted, then scroll internally. They shrink as text is removed. **Start run** submits those answers immediately with the active factory revision and Git base. Keep task type, optional bug ID, stage budget and launch settings under **Advanced settings**. The demo uses fixed task text.

For local runs, show each required worker’s harness, model and readiness in one row. On narrow panels, put the harness and model below the worker name. **Manage harnesses** opens the first harness that needs attention. Show the installed CLI’s subscription sign-in command and let users recheck access. Summarize subscriptions once in the footer and mark workers using API keys in their rows. Disable launch when required access is missing. Disclose the data sent to providers and possible charges. See W33, W34 and W34a in [Pencil](../design.pen).

Opening the draft and previewing a daily schedule never call a model. Show at most one blocker, above the form, with the action that fixes it. Repeat the reason beside **Start run**. Check a commit that needs review first, then an invalid commit, missing session support, a machine or hook problem and a run in progress. Hide the others until it is resolved. A daily schedule can still be saved while a commit waits for review. Offer **Workflow version** only when factory files on disk differ from the last commit. Keep the starting worker or stage under **Advanced settings**. See W02–W02d and W13 in [Pencil](../design.pen).

Keep the primary action visible while scrolling. Disable duplicate submissions, preserve inputs after validation failures and clear the draft on a project change. See [ADR 0028](../adr/0028-task-intake.md).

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

A configured project uses the sidebar in [02H](../design.pen). The project button opens the checkout and machine picker. Its tooltip includes the path, working tree state and revision. Show delivery totals and attention counts only for opted-in projects. Keep the **Project counts on this Mac** control under **Factory → Settings → Defaults**. It applies immediately to this checkout and leaves the factory draft and revision unchanged. Keep New run above the destinations and Machines below them. Collapse the sidebar to icons when requested or when fewer than 768 pixels are available. Below 520 pixels use a drawer. Keep actions and selected resources in the workspace toolbar. Keep review decisions in the footer.

The standard installer adds [Herdr Spaces integration](../adr/0057-herdr-spaces.md) to the active compatible personal layout without creating another layout. Uninstall restores its original Spaces and Tabs references and preserves unrelated edits. H02 and H05 lead to H10–H12 in [05 Work](../design.pen). The sheep beside a local space opens or focuses one Sheep Factory tab for that space. Keep the tab bound to its checkout when another space gains focus. Keep **Activity & notifications** under **Factory → Settings → Defaults**. Enable it for new projects and preserve prior settings on upgrade. This preference is independent of project counts. When off, show only the mark. When on, show a blue dot for running work or an amber badge for pending decisions. Review takes precedence. Send a clickable Herdr notification only for a new decision outside the visible Factory tab. Verify the current run version or comparison again before displaying the review. Never make a decision from a notification.

While Herdr Desktop is open, each active local run gets a [run space](../adr/0062-run-tabs.md) on its worktree. The Spaces list shows it as a worktree under the project's space, with no sheep or factory menu. It opens in the background with a **Steps** tab. Its first pane lists the steps and shows when the run needs a decision. Each started step adds a read-only pane with its result. Runs that started while Desktop was closed get their space when it opens. A run space the owner closes stays closed for that session. Removing the worktree closes the space, or only its viewer panes when the owner added others. **Show run in Herdr** on the run page selects it. Remote runs keep **Open worktree in Herdr**.

The reference panel is 820 × 700. Apply breakpoints to the available width inside the Desktop window border. The expanded sidebar is 188 px wide, with the project switcher aligned to the 64 px workspace toolbar. At 520–767 px, use a 54 px rail. Below 520 px, show the checkout and machine under the destination title and put New run in the Inbox toolbar. On compact panels the navigation button opens a 226 px drawer over the current workspace. Keep the page mounted. Escape, the close button and a click on the dimmed area dismiss the drawer. Selecting a destination also closes it.

```mermaid
flowchart LR
    Width{Panel width} -->|768 px or more| Sidebar[Project sidebar]
    Sidebar <-->|Toggle| Rail[Icon rail]
    Width -->|520 to 767 px| Compact[Compact rail]
    Width -->|Below 520 px| Header[Project toolbar]
    Compact -->|Open navigation| Drawer
    Header -->|Open navigation| Drawer
    Drawer -->|Dismiss| Return[Same workspace]
    Drawer -->|Select| Destination[Selected workspace]
```

| Destination | Sections | What the owner can do |
| --- | --- | --- |
| Work | Inbox, Runs, Schedules | Review decisions, inspect activity and retained branches, enable or pause recurring work |
| Factory | Workflow, Workers, Skills, Automations, Settings, History | Inspect and edit factory files, validate drafts, review diffs and restore earlier revisions |
| Improve | Suggestions, Experiments, Quality | Inspect production cases, compare thresholds, review builder changes and explore metrics |

[ADR 0014](../adr/0014-work.md) defines one project-scoped count for Work and **Needs you**. Show inspections, patch reviews and exhausted deliveries, oldest first within each priority. Then show each eligible, undecided threshold or benchmark comparison. Drafts, rejected changes, stale generations, cached remote results and synthetic examples do not contribute. If improvement evidence cannot be verified, show an unknown count and keep delivery rows accessible.

An active factory without runs, schedules or decisions offers a first task with the checkout, workflow and revision. Patch rows show the changed file count when recorded. Runs use UTC for activity times.

Show the known empty state or cached rows immediately on entering Schedules. Check upcoming times in the background and keep cached rows visible on failure. Disable schedule changes until the read succeeds. See [ADR 0035](../adr/0035-schedule-reads.md).

```mermaid
flowchart LR
    Snapshot -->|No schedules| Empty[Known empty list]
    Snapshot -->|Schedules exist| Prefetch[Prefetch rows]
    Prefetch --> Cache[Checkout cache]
    Cache --> Page[Open Schedules]
    Empty --> Page
    Page --> Read[Refresh schedules]
    Read -->|Same checkout and binding| Updated[Show current rows and controls]
    Read -->|Unavailable| Offline[Keep rows read only]
    Read -->|Checkout changed| Reset[Reset project state]
```

Show each active repository schedule in **Work → Schedules** with its repository state and local permission. Preview the next three UTC times, task and charges before authorizing a Foreman delivery. Show the reason when a schedule cannot run. Provide a conversion preview for eligible UTC daily tasks and route the private draft through Automations. See W19–W21 and F40 in [Pencil](../design.pen).

Open **Schedules → New schedule** directly in daily mode. Show the task, local time, pinned generation, next dispatch and additional times. A stale schedule can be paused. Tell the owner to create a new schedule before dispatching against the changed factory. When Codex is unavailable, preserve the draft and disable **Start run** for one-off Codex deliveries.

Keep other active deliveries in **In progress**. Show the three most recently updated terminal deliveries in **Recent runs**. **Runs** preserves the complete timeline list. Omit the fixed sort order from its toolbar. A schedule summary links to **Schedules** when schedules exist. Opening a scheduled delivery or a proposal's supporting case preserves the originating view. Back and ⌘[ return there. A change opened from Work must still match the listed comparison before exposing its decision controls.

Hide actions until their iteration exists. A view with no data explains what creates its first record. Display unavailable costs as "Unknown". Show status in text. Keep destructive actions distinct and keyboard accessible. Restore focus to the originating row after a detail view closes.

## UI-3 Decisions and reconnect

When Inbox loses its connection, retain the last successful snapshot and UTC time. Disable review, show the last recorded stage of running deliveries and retry automatically. Show the connection error on hover. A successful read restores the live view.

The run view shows the pinned revision, task, acceptance case, attempt and status. During delivery show scope, build, regression, suite and review progress. A terminal link requires a matching address and execution label both when rendered and when opened. Preserve recorded events if that terminal disappears.

Keep the owner actions outside the scrollable evidence area. Show any base comparison, candidate suite and blocking findings. Distinguish an empty suite from passed tests. A failed regression on the original code is the expected reproduction. Keep blocking findings visible while reviewing files. When a failed check or blocking finding prevents acceptance, show it in the footer and let the owner open **Checks & review** there.

| Section | Evidence |
| --- | --- |
| Patch | File names, additions, removals and new tests. Keep each path on one line. Show the filename on narrow panels and the full path on hover. Show one expanded file at a time. Preview supported added or modified PNGs from the reviewed Git tree when expanded. **Open** shows a larger preview and **Save a copy…** exports the original PNG. Keep other binary files and Pencil entries in the file list with a notice. The full text diff omits binary payloads. Preserve the full patch in private evidence. |
| Checks & review | Independent findings, check commands, exit codes, runtime and read-only logs. |
| Decisions | Earlier dispositions, reasons, available evidence and scores released after a decision. Name the task, stage or worker and attempt that each scorer judged. Hide current review controls here. |
| Timeline & details | Run ID, base commit, pinned revision, candidate and evidence digests and recorded events. |

Use one page scrollbar in **Patch** and **Checks & review**. Base and candidate logs expand to fit their recorded output and allow text selection. Place **Full diff** after the file list and **Show by file** above the raw diff. Both views always show additions in green, removals in red and hunk ranges in blue. Keep the original signs visible. File headers and unchanged lines stay neutral. Show unrecognized patches as selectable text.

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
    Review -->|Accept| Branch[Retained branch]
    Form -->|Gate changed| Reload[Clear feedback and inspect new evidence]
```

Open running deliveries on numbered progress, inspections on the last recorded state and accepted runs on the retained branch and decisions. Show timeline events newest first.

```mermaid
flowchart LR
    Patch --> Form[Write feedback]
    Form -->|Open a tab| Read[Inspect current evidence]
    Read -->|Return to feedback| Form
    Form -->|Cancel| Patch
    Form -->|Submit| Gate[Verify current evidence]
    Read -->|Review changed| Reset[Clear feedback]
    Form -->|Review changed| Reset
```

While inspecting evidence from a form, offer **Return to feedback** in place of the decision actions. See [ADR 0034](../adr/0034-work-review.md).

Require a reason for rework or discard. Keep the shadow score hidden until the owner decides. Support an optional acceptance note from Checks & review. Preserve feedback on a refresh of the same gate. Clear it when the gate, version, candidate or evidence changes. Show the local branch after acceptance. No action here pushes or merges. See [ADR 0016](../adr/0016-run-review.md).

On reconnect, load a fresh snapshot before enabling decisions. A stale action shows what changed and requires a fresh choice. A missing terminal leaves the timeline accessible. Show the last refresh time on disconnect and disable writes. The panel can close without canceling work.

## UI-4 Improve

Show ready reviews first in **Suggestions**. Include open investigations, active experiments, production monitoring, discovery and prior decisions. A single false positive can start a manual investigation. A builder suggestion can link to an experiment on the same suite and current base that appended the same instruction. This link indicates a matching edit and does not establish which suggestion produced it.

**Investigate** previews the threshold change, supporting defects, counterexamples and evidence policy. Reserve discovery cases only when the owner chooses a draft. Hide draft actions if the suggestion changes or becomes unavailable. A held-out comparison shows the pair shortfall, false positives, extra holds, check regressions and changed decisions.

**Quality** opens on the production cohort. Show first pass and agreement as rates and false positives as a count. **False positives** and **Agreement** open the contributing runs with revision, evaluator, cohort and score coverage. When scorers have results, **Scorers** shows each target, its pass count and any results without a score. Keep numerator and denominator links, trends, costs and gaps in **All metrics and deliveries**. Back from a patch returns to the same metric and filters.

**Experiments** lists builder comparisons with their status and progress, followed by threshold comparisons. A threshold proposal has one entry with selectable replay history. A builder experiment shows paired hidden test outcomes and any check regressions. Show the complete before and after text for edits that cannot be summarized as one appended instruction. Keep full text available for every edit.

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

Keep the current comparison selected when returning from Quality. Show approval only on the latest eligible comparison listed in Work. Hide owner actions while reading earlier replays. Clear the rejection draft if the comparison changes. Show the patch and required reason together when rejecting. Approval opens the activation record with production observations, the prior revision and the new generation. Offer Undo only for the current activation with a matching rollback request. Keep the owner and recorded decision available after switching revisions. See [ADR 0017](../adr/0017-change-review.md).

## UI-5 Factory

**Automations** lists the repository definitions. Search by name or folder, filter by state and open a definition in Visual or Source. A new draft collects a display name, folder and enabled flag. Add a UTC schedule, provider event or custom event. A custom event takes a name such as `deployment.failed` and optional filter pairs. Choose a worker or stage and write the run prompt. The overflow menu offers rename and delete. Review the exact Markdown before saving. See [automation definitions](04-factory.md#automation-definitions) and F38–F57 in [Factory](../design.pen).

F58–F60 add **Copy command**, a local JSON editor and a match preview with per-field results. Keep the editable sample out of the draft and bridge. Offer **Review access** only for matching active triggers. Under **Work → Runs**, W22 reviews the checkout, generation, task and cost before authorization. W23 filters recent delivery attempts and links duplicates to their original runs. See [local custom events](../operations.md#local-custom-events).

Open the [Workflow editor](../images/factory-workflow.png) directly on the active factory or during first setup. Resume the checkout’s private draft automatically. A later import opens as a preview. History retains read-only access to the exact pinned files.

```mermaid
flowchart TD
    Factory --> Visual[Visual]
    Visual <-->|Same draft| Source[YAML and Markdown]
    Visual --> Save[Autosave and validate]
    Source --> Save
    Save -->|Incomplete| Issue[Preserve input and show diagnostic]
    Issue --> Save
    Save -->|Saved copy changed| Conflict[Inspect local differences]
    Conflict -->|Back| Local[Keep local inputs]
    Local -->|Inspect local edits| Conflict
    Conflict -->|Explicit replacement| Reload[Open the saved copy]
    Reload --> Editor[Visual or Source]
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

Use a contextual selector, **Visual / Source** switch and actions menu in the toolbar. When space is tight, place the selector on a second row and keep both view labels visible. In a stacked workflow, show the open form above the diagram. In Source, link a worker override to the shared skill when one exists. Both views use one checkout draft. See [ADR 0033](../adr/0033-project-sidebar.md).

- **Workflow** shows stages, checks, owner decision and rework. Center the stage diagram and inspector together on wide panels and limit the inspector to 720 px. Keep **Add gate** and **Edit routes** beside their section headings. Select a stage to inspect its prompt, expected output, assignment and model. The model summary opens the assigned worker. Each skill opens its effective definition, including a local override. The small + previews a read-only step between stages. Keep stages the same distance apart in every state. Join them with a continuous line and arrowhead, open **Add stage** in place of the + and keep the **Rework** label clear of the stages. Setup, editing and review share one diagram, drawn as 02F in [design.pen](../design.pen). **Next stage** can open the following step, preview an insertion or move an existing reporting step here. Keep Review last. Cancel leaves the draft intact. Show Undo and **View source changes** after insertion.
- **Edit routes** changes the order, condition and destination of sibling routes. Use the same stage cards and selection highlight for linear and branching workflows. Show the configured stage names, owner questions and route choices in order. When the answer matches the next stage name, point to that card without repeating its name. Draw a return arrow for a retry alongside the forward route. Connect Decision back to the writing stage with the same Rework control used on linear workflows. Show nested stages within their scope and keep off-path stages available for editing. In Work, show the selected route and its reason, session reuse, child results and the next saved step after interruption. A stopped route explains why a new run is needed. A replacement draft for an exhausted run requires discarding the old run before launch.
- **Workers** lists assigned and unassigned definitions. Search names, roles and stage usage. Keep the current selection marked and creation available with no matches. Escape dismisses the menu and restores focus. Assign workers from Workflow. Show reassignment and confirmation in dialogs over the worker editor. Require a compatible replacement before confirming removal of an assigned worker. List local overrides that will disappear. Cancel leaves the assignment and unsaved instructions intact.
- **Skills** distinguishes shared definitions from local overrides. Show which worker receives the override and let the owner return to the shared definition. List the workers that inherit a shared edit. **Manage overrides** opens the worker actions.
- **Settings** offers defaults and owner/scoring controls. **History** opens read-only revisions and their source files. Keep the revision selector separate from the file selector. A comparison or restore preview leaves the active revision unchanged until approval.

Use the field states from **02A Controls** in [design.pen](../design.pen) for stage and worker creation, initial setup and Maximum attempts. Check validity immediately to enable or disable the action. Only show a field error once the user leaves that field. Show a red border and an icon with the correction directly below the input, followed by any helper text. After the first blur, recheck each edit and clear the error immediately when valid. Keep fields independent. Naming a stage leaves its untouched prompt neutral. Cancelling a preview resets its validation state. Reopening an unfinished draft preserves feedback for saved invalid input.

Scope Source to the selected resource. Workflow exposes the blueprint and each stage prompt file once. Workers lists worker definitions, Skills lists shared and worker-specific skills, and Settings exposes defaults and the scorer. Keep these menus scoped when reopening an invalid draft without a Visual view. Use the remaining draft paths and matching revision’s stage references to identify the resources. When `blueprint` is the final top-level mapping key, preserve the hidden portion of `factory.yaml` on edit and revert. Otherwise expose the complete file. Validate the reconstructed file, translate line numbers to the visible section and open full source for a problem in another section. **Edit full factory source** also opens this view directly with a searchable picker. Show the file path and distinguish **Revert section** from **Revert file**. Review the complete draft across all sections.

Save and validate automatically after typing pauses. Save the private draft on navigation. **⌘S** flushes the draft and opens save review for a repository factory. Keep the native input and selection on background replies. Serialize writes per draft. Ignore outdated diagnostics and retry an ambiguous save with the same receipt ID. On a conflicting token, preserve local input and pause ordinary writes. Show file edits against pinned source and pending visual edits against their form values. Back preserves the local copy. Only explicit replacement loads the saved copy. Block review and activation of the stale draft. Recover incomplete input on reopen. Keep navigation, the mode switch, the file toolbar and the footer visible as the source or generated diff scrolls. Let a long file list scroll independently.

Use the **02N Source editor errors** pattern in [design.pen](../design.pen). Reserve a 12 px scrollbar and 4 px gap in every state. Map the file or visible section to vertical segments. Use a lighter shade for visible lines and red for any segment containing an error. Drag the visible group to scroll. Select a segment to visit its lines or jump to its first error. Keep the editor width, indentation and wrapping stable as errors appear and clear.

Tint the full error row, including the line number. Place an alert beside the value or in the gutter when space is tight. Hover or focus the alert to see the line and correction. Suggest a worker only when a single name matches the prefix or supplies one missing character. In setup, show the current error and line in the header. A worker completion temporarily replaces the error hint. Keep the error count in the header. It jumps to the first issue and shows a direction arrow when that issue is offscreen. Previous and next cycle through every problem, including multiple missing fields on one line. Clear the error state after successful validation. Keep draft saving available and block Visual and review while the source is invalid.

For a bound repository folder, keep disk warnings visible in the editor. Omit the folder row in Visual. Show the checkout-relative file path in Source and the full destination above the diff before saving. Use the same comparison for every external edit. Show changes relative to the original and let the owner inspect all three full versions. Keep the private draft while comparing. Offer **Use disk** (⌘↩), **Use draft** (⌘E) and **Combine** (⇧⌘C) for independent additions at the end of a file. Require **Review as new file** to recreate a deleted file. When multiple remaining files all exist on disk, offer **Use disk for all** (⇧⌘↩) or **Use disk for rest** after the first choice. Preserve earlier choices and send the disk fingerprint with the selections for review. Esc exits without saving. After resolving conflicts, show all proposed writes and any separate differences from the active revision. Default to **Save & activate** and allow **Save only** when there are file changes. History offers **Review activation** for valid saved files and **Review approval** for a pending decision. A recovered interruption prompts the owner to review again.

Hide the footer on a clean configured factory. For edits show the change summary, save status, **Discard** and **Review changes**. Keep the green save confirmation separate from validation errors. Ask before discarding. During setup, show the saved status beside **Review setup**. Offer discard from Basics. Show each file name above its [full diff](../images/factory-diff.png) and scroll all changes with the page. A changed generation invalidates the review. Include schedule warnings and a way back to editing. Only an explicit owner action can change the binding. See [ADR 0026](../adr/0026-inline-factory-editing.md).

In **History**, each revision offers **Files & details**. Show its full digest, import directory when recorded and complete pinned file list. A generated revision may have no import directory. Opening factory.yaml or Workflow from this list keeps the selected revision.

**History** separates the active generation, other stored revisions and owner decisions. List every recorded generation, newest first, including separate rows when a restore reuses the same files. Expand **Decision history** for decisions, reasons and follow-up evidence. See [ADR 0036](../adr/0036-factory-review.md). An inspection leaves the active revision, future deliveries and existing runs unchanged. See [ADR 0018](../adr/0018-blueprint.md).

Show the effective model and thinking level on [one button](../images/model-thinking.png) for workers and factory defaults. Mark worker overrides with a dot and explain them on hover. The model and thinking controls inherit independently. **Follow factory default** follows the factory model. Under **Thinking**, **Reset** follows the factory level. **Use factory default** restores both settings. **Codex default** delegates the corresponding setting to Codex. Setup allows both settings. The scorer chooses only a model.

Focus **Search models** on open. Filter the full list of model IDs as the user types, ignoring case and surrounding spaces. Scroll long results inside the picker, keeping search and thinking controls visible. Reveal the selected model on open. Start each search at the top and hide default choices while filtering. Keep **Custom model ID** available even when there are no matches. Clearing restores all choices. Escape closes the picker. Searching, clearing and dismissing leave the model, thinking level and draft untouched.

Keep the picker open when choosing a model for a worker or the factory. Offer the supported explicit levels and preserve the selected value even if it is incompatible. Display a [compatibility warning](../images/model-thinking-warning.png) in the picker and after it closes. Keep manual entry available during discovery and on failure. Persist changes through the existing draft autosave and review flow.

Show compatibility for the selected snapshot and for the exact candidate at review, including YAML edits, imports and restorations. Group identical warnings by stage. Distinguish missing Codex, unavailable metadata and custom IDs from confirmed catalog matches. See [CFG-6](04-factory.md#cfg-6-model-discovery-and-compatibility).

## UI-6 Projects and keyboard navigation

Open **Machines** over the current workspace. Show this Mac with its working runs and both parallel limits in [B05](../design.pen): runs of this project and runs across all projects, each 1–32 or Unlimited. [W28](../design.pen) shows queued runs above the run list with their place in line, **Cancel** and **Change parallel runs**. A queued run's page shows **Queued · Nth in line**, its steps as not started and **Cancel run** ([W29](../design.pen)). See [ADR 0063](../adr/0063-run-queue.md). Also show linked machines, cache ages and an enrollment selector. **Link machine** associates a specific enrollment with this checkout. View the recorded run IDs, timestamps and statuses without fetching task descriptions or approval evidence. Escape returns to Machines, then to the previous workspace. See [ADR 0038](../adr/0038-project-machines.md).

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
| ⌘/ | Toggle keyboard shortcuts |
| ⌘K | Open Projects or step back within it |
| ⌥⌘1, ⌥⌘2, ⌥⌘3 | Work, Factory, Improve |
| ⇧⌘N | New run or initial setup |
| Esc, ⌥⌘B | Back when a return target exists |
| ⌘R | Refresh the current view or reload the local directory cache |
| ⌘1–⌘9 | Open the run tab at that position |
| ⌘↩, ⇧⌘↩ | In Compare changes, use the disk version for this file or all remaining files, respectively |
| ⌘E, ⌘⌫, ⇧⌘C | In Compare changes, use the editor draft, review its removal of a file or combine additions |
| ⌘E | Open the rework or exhaustion reason |
| ⌘⌫ | Open the discard reason |
| ⌘↩, ⌘↩ | Accept the review, or start the run on New run |
| ⌘↩ | In an open reason form, submit Request rework, Mark exhausted, Discard or Close; Accept still needs two presses |

Check the Herdr context every 500 ms. When idle between requests, check data after 2.2 seconds with an active delivery or 12 seconds otherwise. Retry on failure. Keep the last successful timestamp and status visible only on disconnect. Leave ⌘R available for an immediate check.

Toggle the shortcut guide with **⌘/**. Keep keyboard navigation local to the focused panel. Preserve the original run or comparison row focus on return to Work. Closing Projects restores the project button.

Show an action's shortcut in muted text after its label, as in [K01](../design.pen). Show it only while the action is available and the panel is wider than 520 pixels. Icon buttons and run tabs show their shortcut in the tooltip. A shortcut may open a reason or a confirmation. No shortcut enables a schedule. Accept and Start run need two presses of ⌘↩ within 3 seconds on the same evidence ([K02](../design.pen)). The first press outlines the button. Esc, any other key, the timeout or changed evidence disarms it. A click still acts at once. In an open reason form, Cancel shows Esc and the submit button shows ⌘↩ once the reason is valid. The form is itself the confirmation, so one ⌘↩ submits it, except Accept. See [ADR 0066](../adr/0066-button-shortcuts.md).

## Native panel

[Open the panel](../../README.md#install-the-desktop-panel) from the command palette. See the [setup](../images/19-setup.png), [visual workflow](../images/19-visual.png) and [YAML preview](../images/19-yaml.png). The earlier [Work screenshot](../images/13-work.png) shows a pending patch. The [feedback form](../images/15-feedback.png) shows the first attempt and the [review screenshot](../images/15-review.png) shows the second. Improve shows supporting cases, counterexamples, missing labels, the exact threshold diff, replay history and rejection reasons. Eligible comparisons offer **Review improvement** followed by a repository file review. The revision history shows the local owner, generation, previous revision, production outcomes and affected cases. Only the latest active approval offers undo. An unavailable rollback target shows its digest. Quality opens on production data for the current project. Switch to Demo for fixture evidence. The review form captures confirmed defects, scope changes and other reasons.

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

Launch an [offline benchmark](../guide.md#compare-builder-behavior) in the project CLI. Improve → Experiments shows each experiment with its verdict, task outcomes, check regressions, paired pass rates, missing or mixed evidence and model cost. The owner can cancel a running experiment. Use `benchmark show ID` for the complete plan and ordered trial history. Review change shows both instruction texts, the offline environment, cost, tests and protocol. Approval requires an eligible report on the current generation. A rejection records its reason.
