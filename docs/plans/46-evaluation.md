# 46 Expand scorer targets and benchmark variants

**Implemented** · [Alignment review](../open-factory-alignment.md) · Follows [45 Resolve shared components and imports](45-components.md)

Compare named configurations with reproducible task, stage and worker evidence.

[Quality](../specs/06-quality.md) · [Experiments](../specs/07-improvement.md) · [Upstream sections 5.7 and 5.8](https://github.com/warpdotdev/open-factory-spec/blob/131a6e04ef01c287967a0470a55a9cf48b05b907/SPEC.md)

## Decision

Which evaluation scopes and configuration combinations should the first implementation execute? Show the expected trials and cost limits before an owner starts a comparison.

[ADR 0051](../adr/0051-evaluation-scopes.md) records the scope the owner confirmed on 2026-12-22. Score task, stage and worker results with several named scorers. Compare exactly two model or harness configurations of the builder on the same pinned tasks. Report other combinations as unsupported before a trial can start.

## Scope

Resolve multiple uniquely named scorers and their independent defaults. Identify the exact task, stage or worker result being scored. Add named model and harness variants to benchmark planning and show provenance in Improve. Keep the existing paired offline experiment usable.

## Desktop design

See [the review file](../design-46.pen). It is separate from [design.pen](../design.pen) so phases developed in parallel can merge without conflicts.

- E02 lists task, stage and worker scores under **Decisions** on a run.
- E03 adds **Scorers** to Quality, above the reviewed outcomes.
- E04–E05 show the configurations, expected trials and limits before the start command. E05 warns when the trial limit is too low.
- E06 shows a configuration result without an approval action.
- E01 is a proposal. Settings edits only the task scorer in Visual. Edit other scorers in Source.

## Acceptance checks

- [x] Validate exclusive target selection, label scores, sampling boundaries and unresolved targets. Keep retries from counting a result twice.
- [x] Compare two named configurations on the same pinned tasks. Verify each result records the worker, configuration, scorer and starting commit.
- [x] Reject duplicate names, missing tasks and unpinned references. Explain unsupported combinations before any chargeable call.
- [x] Enforce trial and cost limits. Keep exploratory results separate from production evidence and require explicit activation.

## Verification

- [Resolution](../../test/integration/compatibility.test.ts) covers exclusive targets, independent defaults, unknown targets, unresolved imports, custom runners and the unchanged version of a single task scorer. [Components](../../test/integration/components.test.ts) resolve a shared scorer that targets a shared worker.
- [Quality](../../src/quality/report.test.ts) covers sampling at 0 and 100 and counts a retried task once. [Delivery](../../test/integration/delivery.test.ts) scores the accepted second attempt, ignores a repeated completion and passes only the selected output to a stand-in model.
- [Benchmarks](../../test/integration/benchmark.test.ts) compare two configurations on pinned commits, check the provenance of all eight trials, reject unsupported combinations and execution requirements, and stop at the trial limit. A unit check covers the cost ceiling because offline trials always cost zero.
- [Improve](../../test/integration/improve-panel.test.ts) shows expected trials and limits and offers no approval for a configuration comparison. [Work](../../test/integration/work.test.ts) names the result behind each score.

In an isolated check, commit `76e5d50` recorded a paired experiment. This version read identical evidence, produced the same revision digest and approved the change.

On 2026-12-22, after rebasing onto Phases 44 and 45, the static checks and all 319 offline tests passed with Node 26.8.1. `npm run test:desktop` passed 16 private Desktop checks. `npm run test:visual` passed at all five default panel sizes, including five new captures of these screens. `npm run test:live` was not run. No paid model was called. The offline builder is a fixture, so model quality and measured costs remain unverified.

Next proposed phase · [47 Verify end-to-end compatibility](47-conformance.md)
