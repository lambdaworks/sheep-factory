# 39 Author and validate automation files

**Implemented** · [Alignment review](../open-factory-alignment.md) · Follows [38 Save reviewed files and detect repository changes](38-factory-files.md)

Create a portable automation from Visual or Source without starting work.

[Factory editor](../specs/04-factory.md) · [Panel](../specs/01-product.md) · [Upstream section 5.4](https://github.com/warpdotdev/open-factory-spec/blob/main/SPEC.md#54-automations-automationsnameautomationmd)

## Decision

Factory owns definitions. Work owns execution history. Keep the editor available for providers the current machine cannot run. See [ADR 0043](../adr/0043-automation-definitions.md).

## Scope

Read and preserve `automations/<name>/automation.md`. Use the directory as identity and Markdown as the run prompt. Add create, rename, edit and delete to the shared draft, schema diagnostics, completion and revision diff. Resolve worker overrides, inherited defaults and additive repository requirements. Custom events use the provider `custom` with a user-defined event name and optional filters. Dispatch remains in phases 40 and 41. Shared sources remain unresolved until phase 45.

Example for `automations/nightly-review/automation.md` inside the selected root.

```markdown
---
displayName: Nightly review
enabled: true
triggers:
  - provider: schedule
    event: cron_fired
    schedule:
      cron: "0 2 * * 1-5"
---

Review recent changes for regressions and propose a focused fix.
```

## Acceptance checks

- [x] Round-trip the example, a disabled automation and a definition with multiple triggers and filters. Verify omitted worker targets the foreman.
- [x] Reject simultaneous worker and stage targets, unknown targets, stage-level run overrides and missing required triggers. Allow inherited triggers only when resolved.
- [x] Reject missing cron, multiple unnamed inline schedules and schedule fields on non-scheduled events. Preserve unsupported provider data with a clear diagnostic.
- [x] Verify a rename changes identity and the manifest includes the authored bytes. Import, editing and activation alone never grant machine permission to run.

## Verification

See [resolver](../../test/integration/compatibility.test.ts), [editor](../../test/integration/editor.test.ts), [completion](../../src/panel/completion.test.ts) and [schema](../../src/panel/schema-check.test.ts) checks. The [panel test](../../test/integration/workflow.test.ts) exercises draft creation, schedule and custom triggers, switching views, renaming and deleting. Rebuild the editor bundle and exercise both views in Desktop.

Next proposed phase · [40 Dispatch UTC cron and migrate daily schedules](40-cron.md)
