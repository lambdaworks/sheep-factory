# 43 Support multiple gates and targeted entry

**Implemented** · [Alignment review](../open-factory-alignment.md) · Follows [42 Execute blueprint branches and preserve sessions](42-blueprints.md)

Pause for named decisions and start work at an eligible worker or stage.

[Gate authority](../adr/0006-gates.md) · [Delivery](../specs/05-delivery.md) · [Automation definitions](39-automations.md)

## Entry policy

[ADR 0047](../adr/0047-ordered-gates.md) keeps Foreman delivery as the default. A direct start can produce a read-only report. A stage requires an owner-selected, accepted patch and its check results in this checkout.

## Desktop flow

W26–W26b on page **05 Work** of [Pencil](../design.pen) show the screen that asks for an answer. The original G01–G15 frames are no longer in the file. Their IDs remain as [visual captures](35-visual-verification.md). G01–G03 configure ordered gates and routes. G04–G09 follow a decision from Inbox through restart, stale answers and final patch review. G10–G12 compare the default Foreman, an explicit worker and an off-path stage.

G13–G15 cover automated starts, conflicting overrides and authorization for a specific source run.

## Scope

Evaluate gates in declaration order, including conditional gates. Store answers separately from worker output. Bind each answer to the pending gate, scope, attempt, revision and relevant evidence. Show the prompt and requested output in Work.

Resolve direct targets using the activated blueprint. Validate prerequisites even when the target is outside the normal start path. Retain the existing owner decision for patch delivery.

## Acceptance checks

- [x] Exercise two gates, a skipped conditional gate and an edge that uses the first answer. A pending gate survives restart.
- [x] Reject an answer from the wrong project, attempt or gate. Retrying a valid receipt cannot advance twice.
- [x] Target a disconnected stage, an explicit worker and the default foreman. Reject absent required context and forbidden stage overrides.
- [x] Verify a direct start cannot skip required review, manufacture approval or expand file permissions.

## Verification

The [gate tests](../../test/integration/gates.test.ts) exercise ordered decisions, nested scopes, restart, stale receipts, report targets and local authorization. [Work](../../test/integration/work.test.ts) checks the Inbox and answer action. The [Desktop fixture](../../test/support/capture-gates.js) renders G01–G15 in the isolated test window.

The offline demo and isolated Desktop captures require no model credentials. The live Core suite checks the existing delivery, recovery and review paths. A later [real Codex run](47-conformance.md#real-codex-runs-on-2026-12-22) answered one gate and followed its branch.

Next phase · [44 Enforce runner and hook requirements](44-runners.md)
