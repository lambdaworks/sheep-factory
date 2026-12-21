# 46 Expand scorer targets and benchmark variants

**Proposed · Awaiting review** · [Alignment review](../open-factory-alignment.md) · Follows [45 Resolve shared components and imports](45-components.md)

Compare named configurations with reproducible task, stage and worker evidence.

[Quality](../specs/06-quality.md) · [Experiments](../specs/07-improvement.md) · [Upstream sections 5.7 and 5.8](https://github.com/warpdotdev/open-factory-spec/blob/main/SPEC.md)

## Decision for review

Which evaluation scopes and configuration combinations should the first implementation execute? Show the expected trials and cost limits before an owner starts a comparison.

## Scope

Resolve multiple uniquely named scorers and their independent defaults. Identify the exact task, stage or worker result being scored. Add named model and harness variants to benchmark planning and show provenance in Improve. Keep the existing paired offline experiment usable.

## Acceptance checks

- [ ] Validate exclusive target selection, label scores, sampling boundaries and unresolved targets. Keep retries from counting a result twice.
- [ ] Compare two named configurations on the same pinned tasks. Verify each result records the worker, configuration, scorer and starting commit.
- [ ] Reject duplicate names, missing tasks and unpinned references. Explain unsupported combinations before any chargeable call.
- [ ] Enforce trial and cost limits. Keep exploratory results separate from production evidence and require explicit activation.

## Verification

Extend [quality](../../src/quality/report.test.ts), [benchmarks](../../test/integration/benchmark.test.ts) and [Improve](../../test/integration/improve-panel.test.ts) fixtures. Use deterministic scorers and record separately any live model verification.

Next proposed phase · [47 Verify end-to-end compatibility](47-conformance.md)
