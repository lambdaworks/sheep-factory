# ADR 0025. Check compatibility against the local Codex catalog

Accepted on 2026-12-16. Extends [ADR 0024](0024-visual-editor.md).

## Context

Workers can inherit reasoning independently of their model. A model change can leave a worker with an unsupported level even when every file is valid. The factory can use either a private ChatGPT login or a Core API key. A catalog bundled with a CLI cannot confirm what either account can access.

## Decision

Run `codex debug models --bundled` with the same trusted binary lookup used for deliveries. Use a temporary home, no credentials, no project contents and no network. Send visible IDs, supported reasoning levels and API compatibility to Desktop. Keep the result in memory for the current checkout session. Never include it in factory files, revision digests, receipts or approval comparisons.

Show the effective model and thinking level on one control. Keep manual entry inside the picker. Workers can independently return either value to its factory default or delegate it to Codex. Keep the picker open while the owner adjusts the pair. Setup and task scoring expose only the model because they have no independent thinking field. Resolve each worker’s actual settings before checking compatibility. Offer only the explicit levels listed as supported when the catalog supplies that information. Preserve existing selections, custom IDs and YAML edits. Show advisory warnings before activation and launch. A missing or incomplete catalog leaves the regular validator and delivery checks in place.

## Consequences

Discovery requires no inference, account access or change to the worker profile. The list may lag provider changes or omit a usable custom model. Reopening the panel reads the installed catalog again. A provider can still reject a request. Keep the deterministic checks scorer independent of Codex.

[Iteration 24](../plans/24-model-discovery.md) · [Compatibility contract](../specs/04-factory.md#cfg-6-model-discovery-and-compatibility)
