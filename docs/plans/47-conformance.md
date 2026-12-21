# 47 Verify end-to-end compatibility

**Proposed · Awaiting review** · [Alignment review](../open-factory-alignment.md) · Follows [46 Expand scorer targets and benchmark variants](46-evaluation.md)

Publish verified support and migration instructions for the chosen upstream pin.

[Verification](../../README.md#verify) · [Operating guide](../operations.md) · [Visual baseline](35-visual-verification.md)

## Decision for review

What can we claim as supported for this release? Report read, edit and execute results separately, including platform limits and checks that could not run.

## Scope

Exercise a fresh clone and an upgraded private project using isolated stores. Compare CLI and Desktop behavior against the phase 36 fixtures and the reviewed upstream commit. Publish the resulting capability matrix, migration and recovery instructions, examples and remaining gaps.

## Acceptance checks

- [ ] Clone, discover, edit, inspect the Git diff and reopen in a second checkout. Prove shared definitions transfer while grants, secrets and history remain local.
- [ ] Migrate a private project and local schedules. Interrupt and resume migration, reconcile an external edit and restore a revision without duplicate dispatch.
- [ ] Trace an authorized automation through routing, gates, results and scoring. Check offline recovery, unsupported declarations and stale approvals.
- [ ] Verify the old local workflow still runs. Record the upstream commit, fixture hashes, commands, platforms and unverified capabilities with the results.

## Verification

Run `npm run verify`, `npm run test:live` and `npm run test:desktop` in the documented environments. Extend `npm run test:visual` for changed screens and inspect the phase 35 boundary sizes. Keep opt-in SSH, provider and paid model results distinct from offline evidence.

Return to the [implementation guide](../README.md).
