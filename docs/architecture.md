# How Sheep Factory runs a change

[Task map](../AGENTS.md) · [Specifications and decisions](README.md) · [Operating guide](operations.md)

Factory runs as one npm package. Node executes TypeScript directly. Herdr Desktop
loads the JavaScript in `mod/` and talks to the CLI using a versioned protocol.
The CLI also works from a different checkout. The checkout selects the project,
while the absolute CLI path selects the installed code.

## A delivery from request to decision

| Step | Implementation | What to preserve |
| --- | --- | --- |
| Select a checkout | [Store](../src/storage/store.ts) and [identity](../src/projects/identity.ts) | Resolve the canonical repository root at open. A moved checkout requires explicit rebinding. |
| Validate a request | [Panel bridge](../src/panel/bridge.ts), [scheduler](../src/machine/schedules.ts) and [remote destination](../src/machine/remote.ts) use [submit](../src/delivery/submit.ts). | Validate version, project and exact fields. A matching receipt returns the previous result. Reusing an ID for changed input fails. |
| Queue work | [Intake](../src/delivery/intake.ts) also serves the [direct CLI](../src/delivery/cli.ts). | Pin the base commit, factory revision, generation and task. Check capacity and create an isolated Git worktree. |
| Run stages | [Engine](../src/delivery/engine.ts), [stages](../src/delivery/stages.ts) and [worker](../src/delivery/worker.ts) | Commit the dispatch claim before calling Core. Match execution labels and terminal identity before consuming output. |
| Review | [Decision](../src/delivery/decision.ts) and [records](../src/delivery/records.ts) | Verify the gate, candidate, evidence and worktree. Acceptance retains a branch. Rework creates another attempt. |
| Recover or cancel | [Transitions](../src/delivery/transitions.ts) and [coordinator](../src/delivery/coordinator.ts) | Check the current version before writing. A live job stays in cancellation until Core confirms exit. |

The direct CLI drives work synchronously. The structured submission path registers
a coordinator inside the write transaction. The caller wakes it after committing.
A panel refresh can wake a registered delivery after a missed launch. A retried
request must preserve both the original receipt and the single dispatch claim.

## State and ownership

- [Database](../src/storage/database.ts) owns ordered SQLite migrations, transactions,
  snapshots and cleanup. Nested writes use savepoints. Keep a command receipt and
  its mutation in the same transaction. Test upgrades from a previous schema.
- [Artifacts](../src/storage/artifacts.ts) stores content by digest. Verify bytes on
  read. When introducing a new durable reference, check backup, restore and cleanup.
- [Projects](../src/projects/registry.ts) owns rebinding, capacity and opt-in summaries.
  Use the explicit project on the open store. A temporary change to the process
  working directory must leave existing stores attached to their original checkouts.
- [Runtime](../src/runtime/) implements the Core adapter and fixture recovery.
  The fixture command uses [src/fixture.ts](../src/fixture.ts) as a stable executable
  path in persisted job arguments. Its observer and the delivery coordinator have
  different responsibilities. The former exercises the lease and recovery protocol.

## Desktop changes

Start at [main.js](../mod/main.js) for view state and [ui.js](../mod/ui.js) for
routing. [Views](../mod/views/) own screen rendering and share controls through
`shared.js`. [Bridge calls](../mod/bridge.js) cross into the local CLI. The
[snapshot](../src/panel/snapshot.ts) shapes data for display. The [panel command](../src/panel/bridge.ts) adds
pending changes from [activation](../src/activation/service.ts). The [view model](../mod/model.js)
groups those changes and delivery states for Work. [Page reads](../src/panel/pages.ts) return one page without the shared snapshot,
and the [page cache](../mod/page-cache.js) preloads them. See [ADR 0058](adr/0058-page-loading.md). Validate every owner
action again in the engine, even when a button was enabled in a recent snapshot.

A one-time run goes directly to [submit](../src/delivery/submit.ts).
[Preflight](../src/panel/preflight.ts) lets the panel preview a daily schedule offline.
[Repository schedules](../src/machine/automation-schedules.ts) derive from the active revision.
The editor and [scheduler](../src/machine/schedules.ts) share the [UTC evaluator](../src/machine/cron.ts).
The scheduler checks the local grant against the pinned definition before admitting each occurrence.
The [scope stage](../src/delivery/scope.ts) lists committed names for the foreman
after launch, starting with those the task or workflow names. The coordinator validates the selection before reading text for
the builder. Neither the panel nor the launch command takes a list of files.

Keep feature code independent of the panel. [Biome](../biome.json) checks imports in delivery,
machine, projects, runtime and storage. The [installer](../src/panel/install.ts)
copies the entry files, `check.js` and direct JavaScript files under `mod/views/`, writes
the Node and CLI paths, then checks the staged mod before replacing a managed install.

[Model discovery](../src/delivery/models.ts) runs the installed Codex catalog command under offline isolation. The [panel checks](../mod/views/model-checks.js) compare selected settings and review candidates with the returned metadata. Discovery is independent of polling, draft storage and the delivery worker login.

The [autosave controller](../mod/views/draft-save.js) serializes writes per checkout draft and preserves focused inputs. The [autosave service](../src/factory/autosave.ts) validates each change and retains incomplete form data when conversion fails. The [visual form](../mod/views/visual-editor.js) sends field changes to the [visual adapter](../src/factory/visual.ts), which resolves the current files and translates changed settings into file edits. The [factory editor](../mod/views/factory-editor.js) checks the open file with the generated `mod/check.js`, built from the [panel check](../src/panel/schema-check.ts) and the schemas by `npm run build:mod-check`. It sends changed files over the private panel bridge. The [draft service](../src/factory/editor.ts) checks the saved token, prepares a temporary source tree and resolves it through the normal importer. [Manual activation](../src/activation/manual.ts) reconstructs the reviewed change under the receipt transaction and shares the generation check with improvement approvals.

For factories bound inside the checkout, [repository status](../src/factory/repository.ts) reads the factory files and compares their contents with the pinned source and active revision. [File review](../src/activation/files.ts) rebuilds the requested edits, restore or Improve decision and verifies the comparison before confirmation. The [writer](../src/factory/save.ts) journals replacements, verifies the published files and uses the receipt to recover an interrupted save. **Save only** leaves the binding unchanged. See [ADR 0042](adr/0042-repository-saves.md).

## Evidence and improvement

[Quality](../src/quality/) records outcomes independently of delivery decisions.
[Improve](../src/improve/) uses those outcomes for discovery and replay.
[Benchmarks](../src/benchmark/) compare pinned candidates on held-out tasks.
The [panel model](../mod/views/change-model.js) matches a comparison to the
Work queue. [Change detail](../mod/views/change-detail.js) displays its evidence
and links to [Quality](../mod/views/quality.js) for the relevant revision.
The [production follow-up](../src/activation/observe.ts) also pins the generation
and observation window. See [ADR 0017](adr/0017-change-review.md).
Only an explicit [activation decision](../src/activation/service.ts) changes an
existing binding. Approval and undo advance the generation for future work.
Queued deliveries retain their original revision. Exercise both proposal and
benchmark paths when changing revision checks.
