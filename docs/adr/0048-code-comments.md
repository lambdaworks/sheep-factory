# 0048 Keep decisions out of code comments

Accepted on 2026-12-22.

## Context

Comments in the code mixed restatements, workarounds and real decisions. Nothing checked them, so they could go stale or excuse a workaround that later code copied.

## Decision

Record non-obvious decisions here or in a focused ADR. Delete comments that repeat the code. Fix a workaround, or track it as an issue, instead of explaining it in place.

The [source check](../../scripts/check-source.mjs) rejects new comments. Tool directives such as `@ts-expect-error` and `biome-ignore` are allowed. [Comment counts](../../scripts/comment-counts.json) track the comments still permitted per file. Lint fails when a file gains a comment, and also when it loses one until `npm run lint:prune` lowers its count. The first pass left the notes in tests. SQL migrations, generated code and vendored files are outside the rule. See [ADR 0056](0056-biome.md) for the change in tooling.

## Consequences

A reader checks this record before changing the listed symbols, because the code no longer carries the warning. Update an entry in the same change as its symbol, and remove it with the symbol.

## Known workarounds

Desktop 0.1.21 cannot replace these. Its `EditorState` reports `change`, `submit`, `focus`, `blur` and `paste_other` only. Check `~/.config/herdr-app/gpui-kit.d.ts` after a Desktop update and remove an entry once its missing API exists.

- `mod/views/source-layout.js`: completion, diagnostics and the scroll rail assume a 13px Menlo grid with fixed advance and pitch. Needs line rectangles for a text range. The font is safe to assume because `mod/views/factory-editor.js` sets the same family and size on the editor.
- `mod/views/source-editor.js`, `errorInk`: error tokens are painted as a second text layer over the native editor, for simple single-line tokens only. The native text stays selectable, and the caret and selection remain visible through the glyphs. Needs text decorations.
- `mod/views/factory-editor.js`, `trackCursor`: the caret is polled every 200 ms. Needs a selection event. Key and pointer events are not a substitute, because a held arrow key would leave the current line behind until release. The same poll reconciles diagnostics when a native edit reaches autosave before its change callback.

## Decisions moved from the code

### mod

`mod/bridge.js`

- `catalog`: Discovery is optional. Preserve manual entry when Codex is unavailable.
- `spareAge`: Each request needs its own private directory, and allocating one starts the CLI. Allocate the next directory after a write so the following write starts the CLI once. The CLI removes directories left unused for an hour.

`mod/config.js`

- `node`: Replaced with absolute paths by the installer.

`mod/main.js`

- `refresh`: A background poll leaves controls enabled. Locking them for each poll made the panel flash disabled every few seconds while runs were active.
- `refresh`: Keep the current setup step intact until the next one can render. A bare Blueprint would briefly show the configured app shell.
- `validate`: Checking a draft for Visual locks only the editor. The CLI replies in a few hundred milliseconds, and a panel-wide lock flashed every control.
- `pollRunners`: A failed refresh leaves the last observed runner statuses intact.
- `updateRun`: Quality measures the first reviewed candidate, even after rework.

`mod/model.js`

- `readFailed`: A failed read leaves the shown data in place. A cached run detail the owner keeps reading is no longer a placeholder, so later changes to it are reported.
- `fileGroups`: Keep the original indices for revision reads and draft selection.

`mod/page-cache.js`

- `limit`: A full read returns the shared snapshot plus the data of one page. Keep the latest page data so navigation renders that page at once instead of a loading note, while the read that follows refreshes it.
- `pageKey`: The page data a read for the current state returns, or null when the shared snapshot already holds everything the page shows.
- `recall`: Show cached page data on the current snapshot. A cached run detail is marked so the fresh read does not report its newer version as a change.
- `loadPage`: Read one page alone only while the shared snapshot shows the active graph. New run and Factory rely on that graph.
- `warmPages`: Speculative failures stay silent. Opening the page reads it again and reports any error.

`mod/schedule-cache.js`

- `fetchRows`: The controller creates a new state on every checkout switch. Share a speculative read with the first click, but never reuse it after a write.
- `warmSchedules`: Speculative failures must not take the current page offline. Opening Schedules retries and reports any error normally.
- `schedulePage`: Keep automatic refresh of the Inbox count and active runs while this page stays open. A normal click needs only the lightweight read.

`mod/ui.js`

- `renderPanel`: Native editors own the scroll offset. Keep the page header outside it.

`mod/views/autocomplete.js`

- `editorContext`: GPUI ranks bindings by the deepest matching context. The native text control adds its own context below our wrapper. Include that descendant so its newline, indent and movement bindings can't win on depth.

`mod/views/diff-model.js`

- `unifiedRows`: Factory reviews and threshold proposals supply one unified diff per file.
- `instructionRows`: Experiments store two complete versions instead of a unified patch.
- `instructionRows`: Align unchanged lines between edits. Bound the table for large rewrites.
- `patchFiles`: Group only unambiguous Git text patches. Unrecognized output opens verbatim.
- `patchBlocks`: Group consecutive lines to keep long patches cheap to lay out in the page.

`mod/views/draft-save.js`

- `flushDraft`: A save owns its original checkout and controls even after navigation. Never replace focused inputs, including when a newer edit overtakes a reply.

`mod/views/event-test.js`

- `results`: Sibling triggers of this automation are alternatives in real routing.

`mod/views/factory-editor.js`

- `checkDelay`: Schema problems for one file, checked locally after a short pause in typing. Parsing takes 10-20 ms in Desktop, so it never runs on each keystroke.
- `editsKey`: The form the CLI last built, keyed by the file edits it describes. Visual reuses it while those edits are unchanged instead of asking the CLI again.
- `editorReply`: The snapshot poll never replaces native editors or their undo stacks.
- `sourceProblems`: Local checks update while typing. Saved diagnostics also cover references between files, which the per-file schema check cannot resolve.
- `inlineAttemptsIssue`: Keep the saved diagnostic for review gating. The visible field owns the message and its timing, even when autosave replies before the first blur.
- `editorFooter`: Both setup controls are disabled while the preview owns the actions.

`mod/views/factory-model.js`

- `generations`: A restore can activate the same digest twice. The binding and the switch events are authoritative for generations, independently of import order.

`mod/views/factory-navigation.js`

- `sourceResources`: An invalid saved draft reopens without a visual form. Use the draft's paths for navigation until it validates again, including new definitions.

`mod/views/factory-review.js`

- `draftConflict`: Local preview only. Source edits are against the pinned bytes. Unconverted form inputs are compared to their original values, never serialized as YAML.

`mod/views/model-picker.js`

- `optionsHeight`: the worker model list fits between its trigger and the footer. The workspace and notice heights are measured. Allow 144 pixels for the form, or 218 when fields stack, plus 31 for the execution tabs and 14 for their gap. Add 50 when the worker selector moves to its own row. Only the model list shrinks to fit the available space. Its rows keep their height so the list scrolls independently of search and thinking. Update these dimensions with the form in `mod/views/worker.js`.

`mod/views/project-model.js`

- `projectKey`: Keep navigation for this panel lifetime. Rebuild data and inputs on every switch.

`mod/views/routes.js`

- `branchMap`: Draw the actual destinations. A sibling's position in the list does not imply an edge, and disconnected stages stay selectable.

`mod/views/run-model.js`

- `reviewKey`: Identity for local view state. Only the server decides whether a gate is open.

`mod/views/selector.js`

- `selector`: The toolbar navigates a draft. Stage assignment has a separate control.
- `selector`: Pinned actions stay accessible below long search results.

`mod/views/shared.js`

- `interactions`: Attach once when the native control is created. A new form gets fresh controls, so closing a preview also resets its validation history.

`mod/views/source-editor.js`

- `diagnostics`: While typing, keep Review locked but never paint a stale row over new text.
- `pollAlerts`: FocusHandles must be created from an event, never while building a frame. Reuse the small set of handles for the visible inline buttons.
- `sourceEditor`: Receive wheel gestures before the full-height native editor can eat them.

`mod/views/source-layout.js`

- `segments`: Group by logical line, keeping even a single error visible in a long file.

`mod/views/source-scope.js`

- `scopeFor`: A native editor owns only the visible text. The draft always owns the complete file, including the other section's pending changes.

`mod/views/visual-editor.js`

- `workerDialog`: The native scrollbar consumes the full height of its parent. Keep short confirmations intrinsic and bound the list on smaller windows.
- `visualEditor`: Keep the open form in view when the diagram stacks above the editor.

`mod/views/workflow-ui.js`

- `stackFields`: The drawer can leave more workspace than the rail just above its breakpoint.

### scripts

`scripts/build-mod-check.mjs`

- Builds mod/check.js: precompiled schema validators, the YAML parser and src/panel/schema-check.ts in one module that Desktop can load without Node. Run `npm run build:mod-check` after changing schemas/, the pinned upstream schemas or src/panel/schema-check.ts. `--check` fails when the file is stale.
- `validators`: Desktop has no require(): import the two ajv runtime helpers instead.
- `messages`: errorMessage annotations reachable from the factory root, by field pattern.

`scripts/release-herdr.mjs`

- `COPYFILE_DISABLE`: Apple's tar otherwise writes extended attributes as `._` files, which other extractors leave beside the actual files in the factory.

### src/activation

`src/activation/events.ts`

- `record`: A decision saved to the checkout without activating stays pending only while its proposal is undecided and the generation is unchanged.

`src/activation/files.ts`

- `combine`: Combine independent additions only. Overlapping replacements need an explicit choice.
- `sharedFiles`: Review shared bytes separately. These labels are never repository write targets.

`src/activation/manual.ts`

- `activateFactory`: Called inside the panel receipt transaction. Rebuild from the frozen source and the submitted edits so a review cannot authorize different bytes.

`src/activation/service.ts`

- `reviewItems`: Decisions made before decision keys used the plan digest and the experiment ID.
- `pendingChanges`: Polling Work needs the same eligibility checks as review, without running production discovery or computing follow-up metrics for past approvals.
- `switchRevision`: Direct JSON approvals already identify the exact reviewed change. Keep other disk changes and pending Desktop decisions out of that approval.
- `switchRevision`: A saved Desktop decision is pending only while its files are on disk. Files back at the active revision leave nothing to protect.
- `switchRevision`: Retire grants in the activation transaction, including the local source of a converted schedule. Already submitted deliveries retain their run.

### src/benchmark

`src/benchmark/project.ts`

- `showBenchmark`: Reruns can freeze an identical plan. Each experiment gets its own decision.

`src/benchmark/configurations.ts`

- `resolveConfigurations`: The first configuration is the baseline. An empty override list keeps the builder's own settings, so a suite can compare against current behavior.
- `expectation`: The offline builder makes no model requests, so the expected cost is zero.

`src/benchmark/plan.ts`

- `prepareConfigurations`: Both arms use the active revision. Only the builder's model or harness varies.
- `previewBenchmark`: Read-only. The owner can inspect the limits before running anything.

`src/benchmark/report.ts`

- `withinBudget`: An unmeasured cost stops the comparison because the ceiling can no longer be enforced.

`src/benchmark/trial.ts`

- `provenance`: Trials saved before Phase 46 have none.

### src/cli.ts

`src/cli.ts`

- `compileCache`: The panel starts the CLI for every read. Compiling the TypeScript took about a quarter of each start, so reuse compiled code between runs. Load the remaining modules only after enabling the cache. The private state directory holds it because workers cannot write there.
- `main`: A restore needs a new directory, so it never creates the cache.

### src/delivery

`src/delivery/blueprint.ts`

- `roles`: Old manifests encode the writer in the reviewed rework destination.
- `claimSession`: A container owns its child session until the validated result is returned. A leaf child always gets a fresh session, even when the same worker recurs.
- `follow`: Consume the edge and set the next cursor in the same transaction as the completed job. A restart never needs a second call to select a saved edge.
- `follow`: The enclosing worker summarizes the scope before returning its result.

`src/delivery/cli.ts`

- `deliveryCommand`: The owning coordinator stops the worker when it next checks the run.
- `deliveryCommand`: Recover the exact original question for a lost-reply retry. Only the receipt check can replay an answer to a question that has since closed.

`src/delivery/access.ts`

- `findCodex`: Desktop can have a minimal PATH. Never search project-controlled PATH entries or fall back to another installation when the owner specified a binary.

`src/delivery/coordinator.ts`

- `exclusive`: One process drives a run at a time. While another live process owns the run, `busy` answers instead, so two drivers never race between claim and launch.

`src/delivery/decision.ts`

- `finishAcceptance`: Keep the gate after a branch conflict so the owner can accept again with an available name, or discard.

`src/delivery/engine.ts`

- `drive`: Resolve uncertain dispatch by the immutable execution label.
- `close`: RUN-2: the owner closes an unresolved attempt once Core shows no live worker.

`src/delivery/git.ts`

- `timedGit`: Git starts a detached maintenance process after a commit. It writes inside `.git` after the command returns, so removing a repository right away can fail with `ENOTEMPTY`. Keep automatic maintenance off.
- `pathFor`: Check each component before joining so ".." can never disappear during normalization.
- `onlyEdits`: After a crash between applying a build and committing it, the worktree holds either exactly these edits or someone else's changes. Only the first is ours.
- `materialize`: Checkout through an isolated index. No Git metadata enters the test directory.

`src/delivery/hooks.ts`

- `loadHooks`: Read only regular blobs from the pinned commit. Reject symlinks, submodules and replacement refs. Loading runs no program.
- `checkoutHooks`: Copy raw blobs instead of using a Git checkout, so repository filters cannot run outside the sandbox.

`src/delivery/isolation.ts`

- `hookProcess`: When shared temporary folders are blocked, macOS shells write here documents to the working directory. Allow only those `sh-thd` files there. Start a process group so a timeout also stops background children.
- `bundledModels`: The bundled catalog is public metadata. Never give this command the login profile, a worker credential, a project directory or outbound network access.

`src/delivery/models.ts`

- `modelCatalog`: Keep diagnostics private, including raw catalog output and CLI errors.

`src/delivery/records.ts`

- `Run`: Older snapshots retain the original ceiling on worker access.
- `save`: All mutations take place under the store writer lock. A late observer cannot advance a canceled run or consume the same stage twice.
- `save`: Task scoring is independent of the owner receipt.

`src/delivery/scope.ts`

- `validateScope`: A worker can choose any eligible committed file, including one beyond the 300 names it saw. The cap limits prompt size and is not a permission. New paths must be unoccupied and pass the same exclusions.

`src/delivery/stages.ts`

- `consume`: No edge was selected when Foreman routes conflict with the blueprint. Keep the rejected proposal in this event and retry only Scope on an explicit resume, without trusting its file list.

`src/delivery/submit.ts`

- `submit`: The caller wakes the coordinator after the outermost transaction commits.
- `submitRemote`: A definitive rejection must survive a lost reply, just like a start receipt. A delayed duplicate of this attempt must never start after placement moves.

### src/factory

`src/factory/automation.ts`

- `Trigger`: These constraints are shared with Desktop. Structural checks stay in the pinned schema. A reference to a shared component still needs resolution.

`src/factory/autosave.ts`

- `autosave`: Only incomplete form input needs an overlay. Converted fields use the same file edits as YAML, so switching views cannot fork a second draft.

`src/factory/blueprint.ts`

- `graph`: Objects are sorted in canonical manifests. Keep the declaration order separately, including keys that JavaScript would otherwise enumerate as integer indices.
- `graph`: Keep the legacy presentation order and digest for the original fixture.

`src/factory/cli.ts`

- `factoryCommand`: Finish an interrupted Desktop save or starter publication before reading files from the checkout or changing the binding.

`src/factory/components.ts`

- `expand`: Build an in-memory tree. The original Source stays byte-for-byte editable. Only the merged documents enter the normal schema and execution checks.
- `expand`: Dependency references can require a standalone instance even when a local worker also extends the same component.
- `expand`: A virtual addition and a subsequent disk read must have the same order.

`src/factory/destination.ts`

- `folder`: Validate the original spelling before normalizing any path segments. Only the default .factory may be absent. A picked directory must already exist.
- `discoverFactories`: Unsafe, unreadable and missing paths are never offered as imports.

`src/factory/format-edit.ts`

- `formatEdit`: A whole-document YAML render normalizes unrelated quotes and spacing. Replace only changed scalar ranges when the surrounding structure is intact.

`src/factory/portable.ts`

- `Resource`: The JSON schemas check each document before any of these fields are read.
- `discover`: Enumerate the authored tree before checking capabilities. Never traverse unrelated checkout folders or follow links, including inside skill bundles.

`src/factory/profile.ts`

- `buildIndex`: Owner rework identifies the sole stage allowed to produce a patch.

`src/factory/publication.ts`

- `recoverPublication`: The journal survives SQLite rollback. Take the same writer lock as the receipt, so a concurrent reader never undoes an in-flight publication.
- `recoverPublication`: A torn final append cannot have published its link yet.
- `publishFiles`: Publish only a complete file. link fails if another writer claimed the final name, and the journal already identifies our inode.

`src/factory/requirements.ts`

- `runner`: Only project requirements. Setup text, registry keys and extension data stay in the authored source, never in dispatch messages or policy evidence.

`src/factory/resolve.ts`

- `workers`: An explicit empty collection on a worker replaces its default. Factory-wide restrictions are checked separately and cannot be cleared.
- `inspectFactory`: An inspection snapshot deliberately has no adapters, check plan or dispatch graph.

`src/factory/resources.ts`

- `overrideParent`: A canonical override has an implicit parent even without an extends key.

`src/factory/revisions.ts`

- `registerRevision`: Keep shared objects reachable through backup and orphan collection. Only `manifest.files` is used for repository writes.
- `registerRevision`: The caller holds the writer lock. Generated revisions have no external import path.

`src/factory/route-validation.ts`

- `gateComparison`: This narrow form is the exact-answer shortcut offered in Visual. All other conditions retain their natural-language semantics.
- `routeIssues`: Run after structural schema validation, in both Source and the importer.
- `routeIssues`: A cycle with an exit is legal. A reachable dead end is not.

`src/factory/save.ts`

- `recoverSave`: The journal is durable before the first checkout change. A missing receipt rolls back only bytes we wrote. An intervening owner's edit always wins.

`src/factory/schemas.ts`

- `marker`: Editors that use yaml-language-server (VS Code, Zed, Neovim and others) read the first-line comment and resolve its path relative to the file.

`src/factory/scorers.ts`

- `checkLocal`: The local judge reads independent check results. Only Build produces a patch those checks can measure.
- `resolveScorers`: Keep the original manifest shape, and therefore the revision digest, for a factory with a single task scorer. A task scorer has no `target` because its version predates scoped scorers.
- `taskScorerFile`: Return only authored files. A shared scorer has no editable file in the checkout.

`src/factory/selections.ts`

- `selectSources`: Excluded files were checked during import and have no frozen bytes.

`src/factory/shared-source.ts`

- `openGit`: The mapping is owner input. Authored source strings never become Git URLs, shell fragments, local paths or an instruction to contact a forge.
- `openGit`: A branch has priority over a tag.
- `openSource`: A skill can be selected by frontmatter name. Scanning the catalog must not add unrelated skill bodies to the revision or review.

`src/factory/source.ts`

- `profileKeywords`: Values outside the local profile are unsupported; malformed values are invalid.

### src/improve

`src/improve/candidate.ts`

- `resolveThreshold`: File bytes and source hashes change. No other effective setting may change.

`src/improve/policy.ts`

- `rules`: Only a fixed instruction can cross from discovery into a worker prompt.

`src/improve/replay.ts`

- `patterns`: Inputs are newest first. The cohort includes all eligible first candidates, including holds.
- `examples`: Both examples have the same nine scores. Swap which tasks fall below the higher threshold.

### src/machine

`src/machine/automation-schedules.ts`

- `scheduleCounts`: Snapshot polls need only the number of active definitions. Avoid computing calendars, opening task files or prefetching private conversion previews.
- `automationSchedules`: A preview never creates a grant. The stable key deliberately excludes the revision so a reauthorization keeps history and cannot replay an instant.

`src/machine/calendar.ts`

- `calendar`: Resolve each wall time against both offsets on a transition day. A gap has no match, a fold has two. The earlier UTC instant wins.

`src/machine/cron.ts`

- `aliases`: Keep this evaluator independent of Node so Desktop previews and ticks agree.
- `cronPreview`: Include five leap days even across a non-leap century.

`src/machine/event-match.ts`

- `eventIssue`: Desktop and the owner CLI use the same strict, top-level equality checks. A predicate we cannot evaluate must never turn into a wildcard.

`src/machine/events.ts`

- `route`: Two overlapping triggers in one automation are alternatives. Prefer a matching grant but never submit a second run for the same automation.
- `finish`: Retries received while the event waited link to the run it started.
- `drain`: Core, credentials and isolation can recover. Keep the event queued and let the next tick retry instead of spending its delivery ID.
- `recover`: Recover a lost wake only after the claim, start receipt and history commit.
- `intakeState`: Pin authority before waiting on stdin without holding a write lock.
- `readPayload`: Never quote input in diagnostics.

`src/machine/herdr-machines.ts`

- `herdrMachines`: One Core can have more than one SSH address. Keep the address pinned, and leave the editable display name out of the resulting identity.

`src/machine/remote.ts`

- `bridgeFailure`: Older bridges and SSH failures can produce no structured response.
- `ssh`: A temporary installation may live outside the destination's login PATH. The only remote command is the bridge executable. Requests use stdin.
- `placementRefusal`: A refused invocation cannot prove what happened to an earlier transmission. Reject expired or invalid bindings without reading or writing their receipts.
- `serve`: Keep demo available when the Codex executable or login is missing.
- `linkDestination`: A local association never grants access or makes an SSH request.

`src/machine/runner-queue.ts`

- `dispatch`: Commit before entering transport. An older row with no marker or any second send must assume an earlier request reached the runner.
- `dispatch`: A late duplicate may encounter a newer assignment or a receipt.
- `fresh`: Keep the last known snapshot and record this attempt for rotation.

`src/machine/schedules.ts`

- `tick`: a benchmark claim names the process running it in `occurrences.pid`. Close claims whose process is gone, so a killed tick neither stays claimed nor blocks a rebind.
- `tick`: Events keep their pending rows. Schedules still run this tick.
- `tick`: Reuse a verified immutable plan for all triggers in this tick. Check the binding inside each claim transaction in case activation interleaves.
- `tick`: A benchmark that finished before the crash keeps its own result.
- `tick`: Claim every schedule at this tick's time before a benchmark runs, so a long benchmark cannot turn later slots into missed ones.
- `tick`: The clock moved back. Occurrence keys stop a slot running twice.
- `tick`: Recover the commit-to-wake window without issuing a second start.

### src/panel

`src/panel/automation.ts`

- `updateAutomation`: Edit the original YAML nodes, retaining comments and extension fields. Only a deliberate prompt change rewrites the Markdown below the fence.

`src/panel/bridge.ts`

- `unusedAge`: The panel allocates its next request directory before it needs one. Remove directories a closed panel or a failed write left behind. The panel discards an allocation after ten minutes, so an hour never removes one in use.
- `request`: Desktop exec has argv but no stdin. Only an opaque, one-use directory name appears in the process list. The direct CLI accepts the same JSON on stdin.
- `panelCommand`: Missing improvement evidence must leave delivery review accessible.

`src/panel/checkout.ts`

- `openPanelStore`: One process checks both. It fails when HEAD has no commit.
- `panelSchedules`: This route is imported directly by the CLI. Keep editor, model, worker and delivery engine dependencies out of the schedule read path. From `src/delivery/` it loads only `git.ts`, and `entry.ts` with `records.ts` to describe automation targets.

`src/panel/completion.ts`

- `keys`: Only offer the local profile. Imported scopes, for example, are legal in upstream YAML but the delivery engine cannot execute them.
- `completeYaml`: Parse a temporary valid token at the caret. The YAML tree supplies the enclosing mapping, including flow syntax and any siblings below the edit. Never resolve aliases, serialize the document or patch hidden sections.
- `completeYaml`: Incomplete YAML must never interrupt editing or the normal diagnostics.

`src/panel/preflight.ts`

- `preflight`: A preview grants no authority. Start and schedule still validate independently.
- `preflight`: A preview may refer to a source-only import. Surface its blocker before looking up the active plan or contacting Core.

`src/panel/release.ts`

- `stageRuntime`: A concurrent install can have already published this version.

`src/panel/schema-check.ts`

- Instant schema checks for the Desktop editor. scripts/build-mod-check.mjs bundles this module with precompiled validators into mod/check.js, which runs inside Desktop without Node. The complete check still runs on save.
- `locate`: The deepest node on the path. A mapping entry reports its key's line, so a nested block points at its heading.
- `closestAlternative`: A failed oneOf reports the errors of every alternative. Keep only the alternative with the fewest errors, the form the owner most likely meant. Alternatives behind a $ref carry another file's schema path, so the type merge in reduce() covers those.
- `check`: Later syntax errors usually follow from the first one.
- `check`: An unknown key reads best as a removal; other failures use the schema's corrective text when it has one.
- `blueprintOffset`: Keep comments and formatting intact. Only split where both views can be represented by contiguous ranges of the original document.

`src/panel/snapshot.ts`

- `promptSources`: The manifest resolves prompts to text. Recover their origins from the same immutable import, without changing the revision hash or reading the checkout.
- `snapshot`: The panel reads on every refresh. One status call reports both the commit and whether the checkout has changes.

### src/projects

`src/projects/machine.ts`

- `machineName`: macOS can rename the host when the network changes. The store keeps the name it first used, so projects, capacity and remote links stay on one machine. An existing store adopts the name its projects already use.

`src/projects/registry.ts`

- `sharedPatterns`: A machine summary releases only fixed categories, never owner text or task IDs.

### src/quality

`src/quality/events.ts`

- `seal`: The gate is already committed. A racing owner decision wins by delivery version.
- `predict`: A missing record becomes a coverage gap. Never change delivery state on a scoring error.
- `completed`: The first task score keeps the run identity used by earlier records.
- `score`: Only a task score counts the attempts it took. A scoped score judges the final Build output.
- `score`: Launch after the enclosing decision and receipt transaction has returned.

`src/quality/report.ts`

- `scorerResults`: A replacement run supersedes the earlier result even when it has no score. Scores saved before scoped targets describe the whole task.

`src/quality/targets.ts`

- `stageResults`: Evidence replaced by owner rework is no longer in the closed snapshot, so an attempt never adds a result.
- `subject`: Leaving out the attempt and digest makes a repeated event a duplicate.

`src/quality/task.ts`

- `scoreTask`: Claim once, even if Core delivers a duplicate launch.

### src/runtime

`src/runtime/coordinator.ts`

- Bound the lifetime of this fixture observer. A later reconcile can resume from its last committed observation without allocating a second worker.

`src/runtime/core.ts`

- `codexCredential`: Check the worker environment. Only a status word crosses the Core API.

`src/runtime/jobs.ts`

- `prepareJob`: Only called inside the store's dispatch transaction. Old file claims are imported as dispatched even when the previous CLI lost its launch reply.

`src/runtime/recover.ts`

- `start`: A failed reply cannot tell us whether the server accepted the job.

### src/storage

`src/storage/artifacts.ts`

- `putObject`: Call under the same writer lock as reference insertion and orphan collection.

`src/storage/database.ts`

- `transaction`: A bridge receipt and its domain mutation share the outer write lock.
- `pendingMigrations`: The onboarding branch numbered its factory migrations from 13 before runner migrations 13–15 landed. Preserve the factory steps already applied.
- `snapshot`: A second connection copies the committed snapshot while the writer lock excludes migrations, dispatch claims and artifact collection.

`src/storage/receipts.ts`

- `withReceipt`: Preserve the version 1 payload digest for existing panel, scheduler and remote retries.

`src/storage/store.ts`

- `begin`: The JSON bridge returns a durable receipt before waking the coordinator. A retry of the receipt never repeats the wake or the worker launch.
- `begin`: Nothing launched until here, so a blocked dispatch stays cancelable.
