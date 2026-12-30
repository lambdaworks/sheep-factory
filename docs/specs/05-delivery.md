# Delivery and owner review

[Documentation](../README.md) · [ADR 0004](../adr/0004-execution.md) · [ADR 0005](../adr/0005-trust.md) · [ADR 0006](../adr/0006-gates.md)

Deliver one requested change in a detached local worktree. The owner keeps control over the patch. The runtime enforces the approved graph and records every transition.

```mermaid
stateDiagram-v2
    [*] --> Queued
    Queued --> Scope
    Scope --> Build
    Scope --> Planning: optional reports
    Planning --> Build
    Build --> Regression: new Node regression files
    Build --> Check: no new regression files
    Regression --> Check: new tests on base
    Check --> Review: full candidate suite
    Check --> Verification: optional reports
    Verification --> Review
    Review --> AwaitOwner
    AwaitOwner --> Build: rework within budget
    AwaitOwner --> Accepting: valid evidence and owner accepts
    Accepting --> Accepted: branch target confirmed
    AwaitOwner --> Discarded: owner discards
    AwaitOwner --> Exhausted: rework at limit
    Exhausted --> Discarded: close
    Accepted --> [*]
    Discarded --> [*]
```

## FLOW-1 Candidate lifecycle

[Start run](01-product.md#ui-1-project-and-intake) binds a task and acceptance criteria. The existing foreman scopes the work after launch. Owners review the resulting patch. See [ADR 0028](../adr/0028-task-intake.md).

| Step | Inputs and durable outputs |
| --- | --- |
| Queue | Bind task, trusted check plan, active revision and Git base. Start when the project and machine have a free working slot, otherwise wait in the project queue. See [ADR 0063](../adr/0063-run-queue.md). |
| Scope | Foreman records expected behavior, verification steps and intended files. Require a nonempty acceptance case before queueing. |
| Build | Create a separate worktree at the pinned base. Preserve prior changes during rework. Capture the patch and any test edits. |
| Check | Freeze the candidate tree including new files, deletions and modes. Run required checks on a clean materialization of that tree. |
| Review | Give a fresh read-only reviewer the task, patch, checks and acceptance case. Require structured findings, severity and evidence. |
| Await owner | Show the frozen diff and review. Capture disposition and reason. Record the outcome before revealing any shadow recommendation. |
| Accept | Retain the reviewed tree on `herdr/<worktree-name>`. If the name is taken or reserved by a pending acceptance, use the first available suffix starting at `-2`. Record the branch and digest. Leave the original checkout and remotes untouched. |

Conditional transitions use a separate read-only routing call in the enclosing session. The coordinator records all condition results, the selected destination, the reason and the attempt before claiming the next execution. A route with no matches pauses for inspection. Repeating an automatic transition more than three times or exceeding 128 automatic transitions in one attempt also pauses the run. A route chosen explicitly by the owner is excluded from these counts. These limits are independent of the owner's attempt budget. See [ADR 0046](../adr/0046-blueprint-routing.md).

Optional stages return a read-only summary of up to 4096 characters. Before Build they see the scoped files. After checks they see the frozen patch and check results. Forward reports to subsequent workers in the same scope, retain each visit under a distinct evidence key and bind each digest to the owner gate. Rework starts at Build, retains planning reports and reruns downstream stages. The enclosing Foreman session continues across attempts. Each builder and reviewer invocation uses a fresh child session. Unsupported routes fail during validation. See [ADR 0031](../adr/0031-workflow-stages.md).

A new review opens a new gate ID. When the owner requests rework, the reviewer session ends and the foreman dispatches a fresh builder with the prior patch and feedback.

A check failure proceeds to review with a visible failure. A missing check result blocks acceptance. Infrastructure failure follows recovery rules. The coordinator owns the local Git reference. It can prepare a private immutable candidate commit before review. A retry of branch creation verifies the existing target and never overwrites a conflicting reference.

## FLOW-2 Gate rules

A candidate digest covers the base and resulting tree. An evidence digest covers its check plan, results and reviewer output. Validate both at decision time. Recompute the worktree identity before acceptance. Changed files or revised evidence invalidate the open decision.

| Action | Preconditions | Effect |
| --- | --- | --- |
| Accept | Authorized owner, current gate, matching digests, all required checks green, complete review, no unresolved blocking finding | Record acceptance once and retain the exact branch |
| Rework | Current gate and actionable feedback | Increment the builder attempt and clear previous gate authority |
| Discard | Current gate and reason | Close without publication and retain evidence |
| Rework at limit | Third attempt by default | Pause exhausted. Allow discard or a separately linked replacement run. |

The foreman proposes the first applicable edge with a reason for each possible owner action during scope. Validate the routing table before dispatching a builder. Validate the edge against the recorded disposition. An invalid route pauses for inspection. No model can answer a human gate.

## FLOW-3 Interruptions and cleanup

Any active stage can pause for input or inspection. Preserve the previous stage and execution reference. Resume only after [reconciliation](02-runtime.md). A completed route is already durable. Resume continues at the recorded destination without repeating the routing call. A confirmed execution failure records a failed run. Retrying a failed execution keeps the same task identity. After the rework limit, a replacement is a new task linked to the discarded run. The owner can review the new task before starting it. Cancellation remains pending until writers stop. A completed gate cannot be reopened by a late worker result.

Remove only factory-owned clean worktrees after confirming all processes stopped and the owner retained or discarded the patch. Keep unexpected edits for inspection. Never force cleanup of the user's checkout.

Remove the worktree automatically after acceptance retains the branch, after a discard and when a report-only run ends, if no stage job remains and the worktree is unchanged. Do this after the decision commits, so a failed removal never changes the decision or its receipt. A failed or canceled run keeps its worktree until the owner dismisses it. A kept worktree stays until `delivery cleanup` succeeds. See [ADR 0062](../adr/0062-run-tabs.md).

## Iteration 04 CLI contract

Worker tasks may include an optional `bugId` of 1–64 letters, digits, underscores or dashes. Use one stable ID for variants of a bug to exclude them from the same threshold comparison.

The operator selects `--workers`. The older `--codex` spelling still selects the configured workers. Tests also use a deterministic demo adapter, which the CLI and Desktop don't offer. Workers and the demo adapter use the same [delivery engine](../../src/delivery/engine.ts). The standalone scope, build and review stages return strict JSON. A scope response records expected behavior, reproduction, intended files and conditional routes. Builders submit complete file contents or deletions within that scope. A fresh reviewer receives the patch and independent check evidence. The trusted wrapper binds each response to its stage, execution ID and input digest.

Desktop **Start run** and CLI `delivery start ID --workers` check all participating workers before creating a run. Record the executable, version, model, thinking and sign-in method for each. Recheck the selected worker’s version and access method before each dispatch. A mismatch pauses the run for inspection. Keep tokens, API keys and raw provider diagnostics out of evidence.

[Sign in on the execution Mac](../guide.md#worker-harnesses) using the installed CLI. Factory shows sign-in instructions and checks local status. The CLI owns its credentials. Grant read-only access to its native account file for the invocation. An existing Core key is available to new Codex runs only in the absence of a native account file. Never retry a failed subscription request with a key. The [isolation decision](../adr/0005-trust.md) keeps personal configuration outside the worker sandbox.

For Claude Code, require structured output. For Pi and OpenCode, require a completed response stream containing a single JSON object. Validate the payload against the stage schema and verify the returned session identity for continuations. A child starts with a separate session. Only Codex may launch with brokered MCP tools.

The foreman receives up to 1,000 eligible names from the pinned commit. Files and folders named in the task or the stage instructions come first, then names that match task terms, then guide files. The list is a guide, not a limit. The coordinator validates 1–24 exact paths before reading content. Existing paths must match an eligible committed file, listed or not. A rejection names the path and the reason. New paths must be unoccupied. Reject traversal, hidden entries, links, case collisions and sensitive names such as `secrets.json`, `.env` and private keys. The builder receives scoped text files up to 256 KiB. Binary and larger scoped files are listed in `context.opaque` and change only through an MCP server. Both edits and the frozen diff must stay inside that scope. Rework adds the valid file paths named in the owner's feedback, up to the same limit. See [ADR 0071](../adr/0071-rework-scope.md). The foreman may also name up to 24 read-only `references`, hidden guide folders included. Every `AGENTS.md` and `CLAUDE.md` at the root or above a scoped file is added. Later stages receive them as `context.references`, up to 128 KiB each and 384 KiB in all. See [ADR 0065](../adr/0065-content-repositories.md).

When the candidate adds new `.test.js`, `.test.mjs` or `.test.cjs` files, run them on the base for comparison. Skip this stage otherwise. Run the candidate Node suite on a disposable copy of the regular files and record the command, version, duration, exit and bounded log. A factory with `checks: []` skips this stage and shows **No automated checks**. A successful empty TAP suite is labeled **No tests found** and can reach owner approval. A failing suite blocks acceptance. Infrastructure errors stop execution. Require evidence for every performed stage. For deliveries created under the old contract, preserve their original path restrictions and reproduction gate.

The [JSON decision request](03-storage.md#data-2-commands-and-consistency) uses the version and gate fields from `delivery show ID`. Identical retries return the saved response. Continue a queued JSON rework with `delivery resume ID`. Close an attempt whose worker stopped without a result with `delivery close ID REASON`. The interactive rework command continues immediately. The initial profile relies on the local OS user for owner identity.

## Acceptance

Seed a repository where a retry creates a second reminder. Verify the new regression test fails on the old behavior and passes on the candidate. Request rework for a missing offline case. Confirm the old decision cannot authorize the new candidate. Compare accepted tree hashes and verify the original branch, index and files are unchanged.

## Live provider verification

Only model workers receive the macOS DNS responder socket and the system certificate bundle path. Offline code checks retain the network deny rule. The CLI maps known provider failures to fixed diagnostics. Raw provider error streams stay out of delivery history. Run the optional [live exercise](../../test/live/codex-live.ts) with `npm test -- test/live/codex-live.ts` to create a synthetic checkout using Factory's signed-in store. This can incur model charges and retains delivery records under a separate project ID.

## Ordered stage questions and direct reports

The coordinator walks each stage’s gates in YAML order. Build questions follow trusted checks. Additional review questions precede disposition. When a condition is false, retain the skip reason without an answer. A natural-language condition can require an extra worker call. The exact form `Gate "Approach" = "Investigate"` compares a previous answer from this stage visit. Use it in a later gate or on an outgoing edge. Reject unknown or forward references. Commit the selected route before dispatch.

`await_gate` exposes `pendingGate` and waits across restarts. Record each response outside worker reports and include its identity in the evidence for final disposition. Reject a stale question or missing evidence. Replaying the same request ID and payload returns the prior receipt. Rework retains planning answers and opens fresh questions for repeated stages. Only `await_owner` permits patch acceptance. See [ADR 0047](../adr/0047-ordered-gates.md).

The panel shows the question, then the worker’s result, then the answer field. When every route tests this gate against an exact value, require a listed choice and show an optional feedback field. Reject unlisted answers before recording the response. Keep feedback with its stage visit and pass it to subsequent workers separately from the routing value. The field stays above the footer while the result scrolls. On narrow or short panels it follows the result. Attempt, factory and evidence identities are under **Timeline & details**. See W26–W26b in [Pencil](../design.pen).

Render worker reports, summaries and findings as Markdown wherever a run shows them. Show raw HTML as text and images as links, because a worker could use an image URL to send project content to another server. Mermaid blocks in a report appear as source.

An analysis or build result can include up to four `artifacts`, each with `name`, `type` (`svg`, `mermaid` or an MCP screenshot of type `png`), `description` and `source`. Keep them in the run evidence. For a PNG, resolve the stage-local source ID to a verified image and bind its digest to the decision. See [ADR 0068](../adr/0068-preview-decisions.md). Show them with the question about their stage and in **Artifacts**. Give the root Codex reviewer both the latest planning screenshots and the build images so it can compare the selected design to the exported files. If a preview is refused or fails, show the reason and source. The run continues. See [Phase 49](../plans/49-run-artifacts.md).

Use `delivery show RUN` to inspect the pending question. Run `delivery answer RUN GATE_ID "answer text" REQUEST_ID` to answer and continue locally. For a choice, use an exact listed value and optionally append quoted feedback after the request ID. Keep the same request ID on retry. For private answers use the [panel bridge](03-storage.md#panel-bridge) on stdin.

A Codex task on stdin may include `"target":{"worker":"analyst"}` or `"target":{"stage":"summarize","sourceRun":"fix-retries"}`. Omit the target to use the normal Foreman workflow. A successful direct report ends in `reported` with a summary and no candidate or branch. Direct reports cannot request edits, satisfy review or authorize acceptance.
