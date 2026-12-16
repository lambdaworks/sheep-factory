# Herdr Factory implementation guide

Start with [project setup](../README.md#set-up-an-unbound-checkout) or the [local revision walkthrough](../README.md#approve-and-undo-a-local-change). See the [operating guide](operations.md) for local projects, daily schedules, generated experiments and remote access over SSH.

For code changes, use the [task map](../AGENTS.md), [architecture guide](architecture.md) and [verification commands](../README.md#verify).

## How to use each iteration

1. Open the plan and read the linked specification sections. Review proposed decisions that affect the work.
2. Turn the acceptance checks into failing tests or a reproducible manual demonstration.
3. Implement the smallest path that passes them. Keep later capabilities disabled.
4. Run previous checks. Record the commands, results, fixture revision and any machine-dependent gaps in the plan.
5. Check off only verified outcomes. Update the specification and decision record if implementation changes the contract.

Use isolated fixtures for automated checks. A fake adapter can verify recovery logic. A real Core or Desktop milestone also requires a machine-level demonstration. Keep private task text and credentials out of committed evidence.

## Iteration order

| Plan | Requires | Observable result |
| --- | --- | --- |
| [01 Recover one Core job](plans/01-core.md) | None | Recover the same harmless job after a lost launch response. |
| [02 Persist runs and decisions](plans/02-store.md) | 01 | Restart a coordinator without losing events or duplicating work. |
| [03 Validate and snapshot a factory](plans/03-import.md) | 02 | Explain why a local factory can or cannot run before starting any agent. |
| [04 Deliver one local patch through the CLI](plans/04-delivery.md) | 03 | Complete a real bounded fix with independent checks and an owner decision. |
| [05 Review work inside Herdr](plans/05-panel.md) | 04 | Submit, inspect and decide a run without leaving the native panel. |
| [06 Measure real owner outcomes](plans/06-quality.md) | 05 | Display meaningful first-pass and shadow metrics with inspectable denominators. |
| [07 Investigate a threshold change](plans/07-threshold.md) | 06 | Show exactly which decisions a proposed threshold would change. |
| [08 Compare behavior on pinned tasks](plans/08-benchmarks.md) | 07 | Evaluate one builder instruction or skill edit under repeatable conditions. |
| [09 Approve and undo a local revision](plans/09-activate.md) | 08 | Let the owner change future runs and verify that rollback works. |
| [10 Separate project histories](plans/10-projects.md) | 09 | Operate two trusted repositories without mixing work or evidence. |
| [11 Schedule bounded local work](plans/11-schedule.md) | 10 | Create a paused recurring request and run it once per scheduled occurrence. |
| [12 Reconnect to a remote run](plans/12-remote.md) | 10 | Inspect a job on an enrolled machine without local fallback or duplicated work. |

Iteration 05 delivers a usable local factory. Iteration 07 shows the first evidence-backed suggestion. Iteration 09 completes the local improvement loop. Iterations 11 and 12 can proceed independently after project separation.

## Specification index

Each requirement prefix identifies a stable section. Follow the plan links for implementation tasks and verification.

| Specification | Sections | Iterations |
| --- | --- | --- |
| [Product and panel](specs/01-product.md) | UI | [05](plans/05-panel.md), [06](plans/06-quality.md), [07](plans/07-threshold.md), [08](plans/08-benchmarks.md), [09](plans/09-activate.md), [10](plans/10-projects.md), [12](plans/12-remote.md) |
| [Core execution and recovery](specs/02-runtime.md) | RUN | [01](plans/01-core.md), [02](plans/02-store.md), [04](plans/04-delivery.md), [05](plans/05-panel.md), [08](plans/08-benchmarks.md), [12](plans/12-remote.md) |
| [Data and command contracts](specs/03-storage.md) | DATA | [02](plans/02-store.md), [03](plans/03-import.md), [04](plans/04-delivery.md), [05](plans/05-panel.md), [06](plans/06-quality.md), [08](plans/08-benchmarks.md), [09](plans/09-activate.md), [10](plans/10-projects.md), [11](plans/11-schedule.md), [12](plans/12-remote.md) |
| [Factory configuration and compatibility](specs/04-factory.md) | CFG | [03](plans/03-import.md), [04](plans/04-delivery.md), [06](plans/06-quality.md), [08](plans/08-benchmarks.md) |
| [Delivery and owner review](specs/05-delivery.md) | FLOW | [04](plans/04-delivery.md), [05](plans/05-panel.md) |
| [Shadow scoring and quality metrics](specs/06-quality.md) | QA | [06](plans/06-quality.md), [07](plans/07-threshold.md) |
| [Proposals and replay](specs/07-improvement.md) | IMP | [07](plans/07-threshold.md), [08](plans/08-benchmarks.md), [09](plans/09-activate.md) |
| [Activation and rollback](specs/08-revisions.md) | REV | [03](plans/03-import.md), [09](plans/09-activate.md) |
| [Projects, schedules and remote execution](specs/09-expansion.md) | EXT | [10](plans/10-projects.md), [11](plans/11-schedule.md), [12](plans/12-remote.md) |

## Architecture decision records

All records begin as proposed. Mark a decision accepted when the project adopts it. Document the date and rationale. If an accepted decision changes, add a new numbered record and link the superseded record in both directions. Keep historical reasoning intact.

- [0001 Run a local engine behind Herdr Desktop](adr/0001-desktop.md)
- [0002 Keep events and current state in SQLite](adr/0002-storage.md)
- [0003 Implement a versioned Open Factory profile](adr/0003-open-factory.md)
- [0004 Reconcile launches before retrying](adr/0004-execution.md)
- [0005 Separate worktree edits and owner authority](adr/0005-trust.md)
- [0006 Bind owner decisions to an exact candidate](adr/0006-gates.md)
- [0007 Measure recommendations in shadow mode](adr/0007-shadow.md)
- [0008 Compare changes on held-out work](adr/0008-experiments.md)
- [0009 Activate immutable local revisions with owner consent](adr/0009-activation.md)
- [0010 Keep intake and execution scoped to one machine](adr/0010-expansion.md)
- [0011 Review a local starter before binding](adr/0011-setup.md)
- [0012 Bind automation to a checkout and an owner account](adr/0012-machine.md)
- [0013 Generate one bounded edit from discovery evidence](adr/0013-generation.md)

## Integration checks

On 2026-12-16 the following run passed all 119 checks with an SSH destination configured, including the isolated Desktop exercise, Core delivery, task scoring fixture and provider TLS connection. The Desktop exercise retained tree `c94014a41d2e24d6a100b1a405728d37959986fe`. [Live inference](plans/04-delivery.md) ran separately. [Remote verification](plans/12-remote.md) passed on two Macs. The [SSH exercise](operations.md#remote-verification) is opt-in.

```sh
npm run typecheck
HERDR_FACTORY_LIVE_SSH=my-mac npm test -- test/live/remote-live.ts test/live/panel-desktop.ts test/live/panel-live.ts test/live/quality-live.ts test/live/delivery-live.ts test/live/provider-live.ts test/live/panel-native.ts
```

## Assumptions to verify

| Assumption | First check | Consequence if false |
| --- | --- | --- |
| Installed Core supports durable job identity and lookup | 01 | Keep ambiguous jobs in inspection |
| The selected adapter can protect owner state and enforce worker restrictions | 04 | Restrict execution to fake workers until isolation is available |
| A project has enough independently labeled cases | 07 | Keep collecting shadow evidence |
| The destination can authenticate and authorize a remote owner | 12 | Keep the bridge read-only |

The upstream [specification](https://github.com/warpdotdev/open-factory-spec/blob/main/SPEC.md) defines portable behavior. Local extensions and profile limits appear in [factory compatibility](specs/04-factory.md).
