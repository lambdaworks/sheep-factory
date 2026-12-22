# 48 Compare configurations with live models

**Proposed · Awaiting review** · [Alignment review](../open-factory-alignment.md) · Follows [46 Expand scorer targets and benchmark variants](46-evaluation.md)

Measure how two builder configurations perform when they call their real models.

[Experiments](../specs/07-improvement.md) · [Quality](../specs/06-quality.md) · [Evaluation scopes](../adr/0051-evaluation-scopes.md) · [Trust](../adr/0005-trust.md)

## Decision for review

How does the owner authorize spending, and which cost figure enforces the ceiling? Suggested default: each live comparison needs its own authorization, bound to the exact plan digest, trial limit and cost ceiling. Use the cost reported for each completed trial. Stop when that cost is unknown.

## Scope

Phase 46 passes each configuration to a frozen offline builder. Add a separate live adapter that runs the builder with the configured model and harness on the same pinned tasks and hidden tests. Keep the offline adapter as the default. Limit the first version to two builder configurations using Codex on this Mac. Keep live results separate from offline and production evidence.

A trial can exceed the remaining budget before its cost is known. Show that possible overrun before the owner authorizes the comparison.

## Acceptance checks

- [ ] Show the models, expected trials, estimated cost and ceiling before authorization. Changing any of them requires a new authorization.
- [ ] Make no model request without authorization. A worker, schedule or suite file cannot grant it.
- [ ] Record the measured cost, model, worker, configuration, scorer and starting commit for every trial. Stop at the ceiling or the first unknown cost.
- [ ] Recover an interrupted trial without paying for it twice. Report an ambiguous launch for inspection.
- [ ] Label live results in Improve. Never mix them with offline pairs, and never activate a configuration automatically.

## Verification

Cover authorization, limits, recovery and cost accounting with a stand-in Codex program that reports fixed costs. Run a real comparison only as a separate opt-in check with an owner-approved budget, and record its cost with the result.

Return to the [implementation guide](../README.md).
