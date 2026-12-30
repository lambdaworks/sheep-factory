# 0070 Remove the reminders demo from the panel and CLI

Accepted on 2026-12-30. Changes [UI-1](../specs/01-product.md#ui-1-project-and-intake), the [delivery CLI](../specs/05-delivery.md#iteration-04-cli-contract) and [quality](../specs/06-quality.md).

## Context

The reminders demo let people try a run without model credentials. It added a **Reminders demo** choice to New run, a **Demo** cohort to Quality and the `delivery demo`, `delivery start --demo` and `benchmark demo` commands. Real projects never use it, and the extra choice made New run and Quality harder to read.

## Decision

- New run always uses the configured workers. Quality shows production deliveries only.
- The CLI drops `delivery demo`, `delivery start --demo` and `benchmark demo`. The Desktop snapshot no longer reports the demo task.
- The deterministic `demo` adapter stays in the delivery engine as a test fixture. Tests seed the reminders checkout with `test/support/demo-project.ts` and build benchmark fixtures with `test/support/benchmark-fixture.ts`.

## Consequences

- Trying Sheep Factory needs a worker sign-in, and model runs can incur charges.
- The Linux runner only supports the demo adapter, so it can't take runs until it gains model workers.
- Internal paths still accept the demo adapter: schedules, the runner queue and the quality report's `demo` cohort. Tests depend on them.
