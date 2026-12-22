# 47 Verify end-to-end compatibility

**Implemented · Offline profile · 2026-12-22** · [Alignment review](../open-factory-alignment.md) · Follows [46 Expand scorer targets and benchmark variants](46-evaluation.md)

Publish verified support and migration instructions for the chosen upstream pin.

[Verification](../../README.md#verify) · [Operating guide](../operations.md) · [Visual baseline](35-visual-verification.md)

## Decision

Claim only what a test demonstrates. [Open Factory compatibility](../compatibility.md) states one result for each kind of declaration, where it can be added, platform limits and known gaps. The conformance test fails when the page and the behavior differ.

## Scope

Exercise a fresh clone and a new project using isolated stores. Compare CLI and Desktop behavior against the phase 36 fixtures and the reviewed upstream commit. Publish the resulting capability matrix, migration and recovery instructions, examples and remaining gaps.

## Acceptance checks

- [x] Clone, discover, edit, inspect the Git diff and reopen in a second checkout. Prove shared definitions transfer while grants, secrets and history remain local.
- [x] Migrate local schedules. Interrupt and resume migration, reconcile an external edit and restore a revision without duplicate dispatch.
- [x] Trace an authorized automation through routing, gates, results and scoring. Check offline recovery, unsupported declarations and stale approvals.
- [x] Verify the local workflow still runs. Record the upstream commit, fixture hashes, commands, platforms and unverified capabilities with the results.

## Verification

The [conformance suite](../../test/integration/conformance.test.ts) has four tests. Each uses disposable checkouts.

- **Second checkout.** Two clones of one origin use separate stores. A reviewed edit changes one line and adds one automation in Git. The second clone resolves the same revision with no grants, schedules, runs or events. A private marker from the first store appears in neither the origin nor the clone.
- **Schedule migration.** The writer process stops after its first file. Reopening rolls back the partial save and leaves the original schedule enabled. An outside edit needs an explicit choice and survives. The migrated trigger submits one run across repeated ticks and a reopened store. Restoring the first revision starts nothing on the next two days.
- **Automation trace.** An authorized event starts a run with the Codex adapter and a stand-in program. Core loses the first launch reply, and the run resumes without launching that stage again. The owner's answer selects the branch. Checks, review, acceptance and two scores follow. An unsupported webhook prevents activation. Stale answers, evidence and grants are refused.
- **Support table.** Each of 24 declarations goes through the CLI, the Desktop import preview, the Desktop editor and a launch attempt.

[Repository tests](../../test/integration/repository.test.ts) also confirm that `factory refresh` recovers an interrupted save first.

### Results on 2026-12-22

Run on macOS 26.5.2 (Apple silicon) with Node 26.9.0, Herdr Core 0.1.16, Herdr Desktop 0.1.21 and Git 2.50.1. The Node version pinned in `.nvmrc` is 26.8.1 and was not installed. The upstream commit and fixture hashes are on the [compatibility page](../compatibility.md).

| Command | Result |
| --- | --- |
| `npm run check` | Passed |
| `npm test` | 324 of 324 passed |
| `npm run test:live` | 6 of 6 passed |
| `npm run test:desktop` | 16 of 16 passed |

`npm run test:visual` was not run because no screen changed. The SSH, external TLS and paid model checks were not run. A real Codex run through branches, gates and automations remains unverified.

Return to the [implementation guide](../README.md).
