# Iteration 24. Discover Codex models and check settings

[Documentation](../README.md) · Requires [23 Visual editing](23-visual-editor.md) · [ADR 0025](../adr/0025-model-discovery.md)

## Scope

[Factory panel](../specs/01-product.md#ui-5-factory) · [Compatibility contract](../specs/04-factory.md#cfg-6-model-discovery-and-compatibility) · [Panel commands](../specs/03-storage.md#panel-bridge)

## Implementation order

1. Read the trusted CLI's bundled catalog in an offline sandbox. Return only visible model IDs and compatibility metadata.
2. Load the list once per checkout session. Keep manual entry available during lookup and on failure.
3. Check the effective model and reasoning together as the owner edits defaults and workers. Offer the local scorer separately.
4. Review candidate settings from the resolved files. Warn on the selected revision, before file suggestions and at launch review.
5. Verify with an isolated executable, a disposable Desktop project and the installed CLI.

## Acceptance checks

- [x] An invalid executable, malformed catalog or missing model preserves manual entry.
- [x] Hidden records, prompt text and credentials never appear in picker data.
- [x] A worker override with inherited reasoning shows the affected level. Selecting a supported level clears the warning.
- [x] A custom model remains reviewable. The panel checks the proposed YAML settings before they become active.
- [x] The local scorer is excluded from Codex compatibility checks. API key warnings use the confirmed launch authentication method.
- [x] Desktop saves, reviews, activates and restores the edited revision in a disposable checkout.
- [x] [Compare separate and combined controls](../prototypes/model-thinking-compare.html). Verify the [combined picker](../images/model-thinking.png) in Desktop, including an [inherited level warning](../images/model-thinking-warning.png) and independent model resets.

## Verification

Run `npm run check`, `npm test`, `npm run test:live` and `npm run test:desktop` separately. Inspect `node src/cli.ts panel models` in a checkout. The [picker](../images/24-models.png) and [warning](../images/24-warning.png) screenshots use a three-model test catalog with deliberately limited reasoning options.

On 2026-12-16 formatting, lint, type checks, 141 offline tests, five live Core checks and two Desktop tests passed. Desktop retained tree `c94014a41d2e24d6a100b1a405728d37959986fe`. The installed Codex CLI 0.178.0 returned 12 visible models through the panel command in a disposable store. The managed installation matched the tested source. No paid inference or account entitlement check ran.
