# Iteration 13. Organize work and decisions

[Documentation](../README.md) · [UI-1 through UI-3](../specs/01-product.md) · [ADR 0014](../adr/0014-work.md)

## Scope

Give the owner one place to see what requires action in the confirmed checkout. Preserve the existing setup, delivery, comparison, activation and remote authorization rules.

## Implementation order

1. Project eligible comparisons into ordinary panel reads. Reuse the activation eligibility checks and keep the full comparison behind Review change.
2. Group deliveries and changes in Work. Route supporting cases and scheduled runs back to the originating view.
3. Move project selection to the header. Split Improve into Suggestions, Experiments and Quality. Put Blueprint and Revisions in Factory.
4. Check the native panel in a disposable Desktop home, including setup, reopening and the second patch review.

## Acceptance checks

- [x] The Work badge counts every local inspection, pending patch, exhausted run and eligible comparison once. Active deliveries and recent history are separate.
- [x] The exact threshold or builder comparison opens from Work. A newer comparison invalidates that link. A final decision removes the entry.
- [x] Crossing a space or project boundary clears drafts and requires confirmation. Back returns to the originating proposal or schedule.
- [x] Factory exposes the existing revision history and undo. Improve retains the unbound setup path, benchmarks, production evidence and demos.
- [x] The native panel reopens during a demo run. Requesting rework and accepting the second attempt leaves the checkout HEAD unchanged.

## Verification

Run `npm run check`, then run the following separately to avoid concurrent Desktop checkers. Each command also exercises the offline suite.

```sh
npm test -- test/live/panel-native.ts test/live/panel-live.ts
npm test -- test/live/panel-desktop.ts
```

On 2026-12-16, formatting, lint and type checks passed. The native and Core checks passed 117 tests. The Desktop walkthrough passed 116 tests. Both totals include the same 115 offline tests.

The [Work screenshot](../images/13-work.png) shows a patch waiting for the owner in the isolated reminders checkout. The accepted second attempt retained tree `c94014a41d2e24d6a100b1a405728d37959986fe`. The native fixture also renders both kinds of factory review in a narrow panel.

## Follow-up iterations

The [interactive prototype](../prototypes/factory.html) also sketches later changes. These are separate from iteration 13.

| Iteration | Focus | First check |
| --- | --- | --- |
| [14](14-intake.md) | Setup and New run | Resolve missing prerequisites and invalid write paths before launch. |
| [15](15-review.md) | Run detail and review | Keep decisions accessible while reading a long diff. |
| [16](16-improve.md) | Improve | Connect discovery, paired experiments and quality trends to one proposal. |
| [17](17-factory.md) | Factory | Inspect workers, skills and rules in their stage context. |
| [18](18-navigation.md) | Multiple projects and keyboard navigation | Distinguish cached remote state and preserve the current project during navigation. |
