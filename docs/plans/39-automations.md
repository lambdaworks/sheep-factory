# 39 Author and validate automation files

**Proposed · Awaiting review** · [Alignment review](../open-factory-alignment.md) · Follows [38 Save reviewed files and detect repository changes](38-factory-files.md)

Create a portable automation from Visual or Source without starting work.

[Factory editor](../specs/04-factory.md) · [Panel](../specs/01-product.md) · [Upstream section 5.4](https://github.com/warpdotdev/open-factory-spec/blob/main/SPEC.md#54-automations-automationsnameautomationmd)

## Decision for review

Should Factory own definitions and Work own execution history? Keep the editor available for providers the current machine cannot run.

## Scope

Read and preserve `automations/<name>/automation.md`. Use the directory as identity and Markdown as the run prompt. Add create, rename, edit and delete to the shared draft, schema diagnostics, completion and revision diff. Resolve worker overrides, inherited defaults and additive repository requirements. Defer dispatch to later phases.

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

- [ ] Round-trip the example, a disabled automation and a definition with multiple triggers and filters. Verify omitted worker targets the foreman.
- [ ] Reject simultaneous worker and stage targets, unknown targets, stage-level run overrides and missing required triggers. Allow inherited triggers only when resolved.
- [ ] Reject missing cron, multiple unnamed inline schedules and schedule fields on non-scheduled events. Preserve unsupported provider data with a clear diagnostic.
- [ ] Verify a rename changes identity and the manifest includes the authored bytes. Import, editing and activation alone never grant machine permission to run.

## Verification

Extend [resolver](../../test/integration/factory.test.ts), [editor](../../test/integration/editor.test.ts), [completion](../../src/panel/completion.test.ts) and [schema](../../src/panel/schema-check.test.ts) checks. Replace the blanket directory rejection test with file-level cases. Rebuild the editor bundle and exercise both views in Desktop.

Next proposed phase · [40 Dispatch UTC cron and migrate daily schedules](40-cron.md)
