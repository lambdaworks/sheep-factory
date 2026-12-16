# Delivery and owner review

[Documentation](../README.md) · [ADR 0004](../adr/0004-execution.md) · [ADR 0005](../adr/0005-trust.md) · [ADR 0006](../adr/0006-gates.md)

The first complete workflow fixes one reproducible bug in a local worktree. The owner keeps control over the patch. The runtime enforces the approved graph and records every transition.

```mermaid
stateDiagram-v2
    [*] --> Queued
    Queued --> Scope
    Scope --> Build
    Build --> Regression: freeze candidate tree
    Regression --> Check: new tests on base
    Check --> Review: full candidate suite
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

Before queueing, [Desktop file selection](01-product.md#ui-1-project-and-intake) can ask Codex for a proposed list of paths. This step has no checkout access and grants no write permission. The owner approves exact paths on launch or when saving a paused schedule. The CLI continues to require explicit paths. The scope worker runs inside the approved limits and cannot expand them. See [ADR 0021](../adr/0021-file-permissions.md).

| Step | Inputs and durable outputs |
| --- | --- |
| Queue | Bind task, trusted check plan, active revision and Git base. Allow one active writer per project initially. |
| Scope | Foreman records expected behavior, failing case and intended files. Require a nonempty acceptance case before queueing. |
| Build | Create a separate worktree at the pinned base. Preserve prior changes during rework. Capture the reproduction, test edit and fix. |
| Check | Freeze the candidate tree including new files, deletions and modes. Run required checks on a clean materialization of that tree. |
| Review | Give a fresh read-only reviewer the task, patch, checks and acceptance case. Require structured findings, severity and evidence. |
| Await owner | Show the frozen diff and review. Capture disposition and reason. Record the outcome before revealing any shadow recommendation. |
| Accept | Preserve a local branch pointing at the reviewed tree. Record the branch and digest. Leave the original checkout and remotes untouched. |

A new review opens a new gate ID. When the owner requests rework, the reviewer session ends and the foreman dispatches a fresh builder with the prior patch and feedback.

A check failure proceeds to review with a visible failure. A missing check result blocks acceptance. Infrastructure failure follows recovery rules. The coordinator owns the local Git reference. It can prepare a private immutable candidate commit before review. A retry of branch creation verifies the existing target and never overwrites a conflicting reference.

## FLOW-2 Gate rules

A candidate digest covers the base and resulting tree. An evidence digest covers its check plan, results and reviewer output. Validate both at decision time. Recompute the worktree identity before acceptance. Changed files or revised evidence invalidate the open decision.

| Action | Preconditions | Effect |
| --- | --- | --- |
| Accept locally | Authorized owner, current gate, matching digests, all required checks green, complete review, no unresolved blocking finding | Record acceptance once and retain the exact branch |
| Rework | Current gate and actionable feedback | Increment the builder attempt and clear previous gate authority |
| Discard | Current gate and reason | Close without publication and retain evidence |
| Rework at limit | Third attempt by default | Pause exhausted. Allow discard or a separately linked replacement run. |

The foreman proposes the first applicable edge with a reason for each possible owner action during scope. Validate the routing table before dispatching a builder. Validate the edge against the recorded disposition. An invalid route pauses for inspection. No model can answer a human gate.

## FLOW-3 Interruptions and cleanup

Any active stage can pause for input or inspection. Preserve the previous stage and execution reference. Resume only after [reconciliation](02-runtime.md). A confirmed execution failure records a failed run. A replacement keeps the same task identity. Cancellation remains pending until writers stop. A completed gate cannot be reopened by a late worker result.

Remove only factory-owned clean worktrees after confirming all processes stopped and the owner retained or discarded the patch. Keep unexpected edits for inspection. Never force cleanup of the user's checkout.

## Iteration 04 CLI contract

Codex tasks may include an optional `bugId` of 1–64 letters, digits, underscores or dashes. Use one stable ID for variants of a bug to exclude them from the same threshold comparison.

The operator selects `--demo` or `--codex` explicitly. Both use the same [delivery engine](../../src/delivery/engine.ts). The standalone scope, build and review stages return strict JSON. A scope response records expected behavior, reproduction, intended files and conditional routes. Builders submit complete file contents or deletions within that scope. A fresh reviewer receives the patch and independent check evidence. The trusted wrapper binds each response to its stage, execution ID and input digest.

Desktop **Review run** checks the selected adapter before the owner confirms. Desktop **Start delivery** and CLI `delivery start --codex` use the same credential check before creating a run. The [isolation decision](../adr/0005-trust.md) keeps the personal Codex home outside the worker sandbox.

```mermaid
flowchart TD
  Start[Start Codex delivery] --> Key{Core API key configured?}
  Key -->|Yes| API[Use Core key]
  Key -->|No or unknown| Login{Factory ChatGPT login verified?}
  Login -->|Yes| Profile[Use private Factory profile]
  Login -->|No| Stop[Show setup instructions without queuing]
  API --> Probe[Check worker isolation and startup]
  Profile --> Probe
  Probe -->|Pass| Queue[Record auth method and queue delivery]
  Probe -->|Fail| Stop
```

Before queuing, convert file names with a leading `./` or an exact checkout prefix to project-relative paths. Store the resulting names as the approved scope and use them in every stage. Reject duplicate entries after conversion. Report the position of an invalid **Allowed writes** entry and how to correct it. Each entry names one file. Wildcards, directories, hidden components, parent traversal and links cannot expand the scope.

The local check plan runs only new regression files against the base with those files overlaid. It then runs the complete Node test suite on the candidate. Each run uses a separate index and disposable directory. Record the Node version, command, exit status, elapsed time and bounded redacted TAP excerpt. An invalid result, empty suite or infrastructure error stops execution. An ordinary test failure remains visible at review.

The [JSON decision request](03-storage.md#data-2-commands-and-consistency) uses the version and gate fields from `delivery show ID`. Identical retries return the saved response. Continue a queued JSON rework with `delivery resume ID`. The interactive rework command continues immediately. The initial profile relies on the local OS user for owner identity.

## Acceptance

Seed a repository where a retry creates a second reminder. Verify the new regression test fails on the old behavior and passes on the candidate. Request rework for a missing offline case. Confirm the old decision cannot authorize the new candidate. Compare accepted tree hashes and verify the original branch, index and files are unchanged.

## Live provider verification

Only model workers receive the macOS DNS responder socket and the system certificate bundle path. Offline code checks retain the network deny rule. The CLI maps known provider failures to fixed diagnostics. Raw provider error streams stay out of delivery history. Run the optional [live exercise](../../test/live/codex-live.ts) with `npm test -- test/live/codex-live.ts` to create a synthetic checkout using Factory's signed-in store. This can incur model charges and retains delivery records under a separate project ID.
