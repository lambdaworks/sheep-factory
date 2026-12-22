# 48 Compare configurations with live models

**Implemented with a stand-in Codex · Real comparison awaits owner approval · 2026-12-22** · [Alignment review](../open-factory-alignment.md) · Follows [46 Expand scorer targets and benchmark variants](46-evaluation.md)

Measure how two builder configurations perform when they call their real models.

[Experiments](../specs/07-improvement.md) · [Quality](../specs/06-quality.md) · [Evaluation scopes](../adr/0051-evaluation-scopes.md) · [Trust](../adr/0005-trust.md)

## Decision

The owner approves a maximum number of trials and tokens, bound to the exact plan digest. A dollar estimate appears only when the owner supplies prices. See [ADR 0053](../adr/0053-live-trials.md).

## Scope

Phase 46 passes each configuration to a frozen offline builder. Add a separate live adapter that runs the builder with the configured model and harness on the same pinned tasks and hidden tests. Keep the offline adapter as the default. Limit the first version to two builder configurations using Codex on this Mac. Keep live results separate from offline and production evidence.

A trial can exceed the remaining budget before its cost is known. Show that possible overrun before the owner authorizes the comparison.

## Acceptance checks

- [x] Show the models, expected trials, trial and token limits and any dollar estimate before authorization. Changing any of them requires a new authorization.
- [x] Make no model request without authorization. A worker, schedule or suite file cannot grant it.
- [x] Record the measured tokens, model, worker, configuration, scorer and starting commit for every trial. Stop at a limit or the first unknown token count.
- [x] Recover an interrupted trial without paying for it twice. Report an ambiguous launch for inspection.
- [x] Label live results in Improve. Never mix them with offline pairs, and never activate a configuration automatically.

## Commands

Run these in the project checkout. The active factory needs a suite with [two named configurations](../specs/04-factory.md#named-configurations). Sign in with `delivery login`, or set `CODEX_API_KEY` in the terminal.

```sh
node "$cli" benchmark live plan SUITE TRIALS TOKENS [PRICES.json]
node "$cli" benchmark live authorize ID SUITE TRIALS TOKENS PLAN_DIGEST [PRICES.json]
node "$cli" benchmark live run ID
```

`plan` saves nothing and sends nothing. `authorize` saves the approval. Only `run` sends requests. Use `show ID`, `list` and `cancel ID` to inspect or stop a comparison. A cancellation takes effect after the current request. The prices file gives each model `input`, `output` and optional `cached` dollars per million tokens.

## Verification

`test/integration/live-benchmark.test.ts` covers authorization, limits, missing usage, recovery and separation with a stand-in Codex that reports fixed token counts. The stand-in rejects any prompt that contains the hidden tests or success criteria.

No real model has been called. The token count format from a real Codex run is unconfirmed. If it differs, the comparison stops after one trial. Run a real comparison only with an owner-approved limit, and record its tokens here.

Return to the [implementation guide](../README.md).
