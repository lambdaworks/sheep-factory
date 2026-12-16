# Iteration 12. Reconnect to a remote run

[Documentation](../README.md) · Requires [10 Separate project histories](../plans/10-projects.md)

Inspect a job on an enrolled machine without local fallback or duplicated work.

## Scope

[Product and panel](../specs/01-product.md) · [Core execution and recovery](../specs/02-runtime.md) · [Data and command contracts](../specs/03-storage.md) · [Projects, schedules and remote execution](../specs/09-expansion.md)

Requirements cover UI-3, RUN-2, DATA-2, EXT-3.

[ADR 0001](../adr/0001-desktop.md) · [ADR 0002](../adr/0002-storage.md) · [ADR 0004](../adr/0004-execution.md) · [ADR 0005](../adr/0005-trust.md) · [ADR 0006](../adr/0006-gates.md) · [ADR 0007](../adr/0007-shadow.md) · [ADR 0010](../adr/0010-expansion.md)

## Implementation order

1. Document the enrollment and authorization model with a threat review before enabling remote mutations.
2. Negotiate machine identity, protocol and capabilities. Bind a destination project.
3. Start with read-only status and terminal links. Add destination-authorized commands with request receipts.
4. Implement stale snapshots, reconnect and machine removal. Keep raw artifacts at the destination.

## Acceptance checks

- [x] Exercise a fake bridge before a two-machine test. Reject version mismatch, changed identity and revoked access.
- [x] Lose the reply after remote creation in the test bridge. Reconnect by request ID and find exactly one job.
- [x] Disconnect the test bridge during review. Confirm the local cache stays read-only, the destination gate stays open and no delivery, decision receipt or artifact appears in the client store.
- [x] Verify SSH reconnect and terminal observation on a second enrolled machine.

## Verification on 2026-12-16

Completed on two Macs using the [live SSH test](../../test/live/remote-live.ts). The destination ran Node 25.8.1, Herdr Core 0.1.16 and Apple Git 2.50.1. The test installed a temporary bridge and used a disposable reminders checkout, separate stores and the deterministic demo adapter. The reminders factory revision was `8dfac6d86c81f32c52f27f18496effd1e7fe7a8404722d5cd947e0bb69a0799c`. No Codex credentials or permanent enrollment were needed.

| Event | Observed result |
| --- | --- |
| Enroll read-only, then try to start | The client rejected the start. The destination issued a fresh identity for start access. |
| Suppress the first reply after remote creation, then resend the same request | One delivery with one claim each for scope, build, regression, check and review |
| Attach with `hc attach --observe`, disconnect the SSH observer and reconnect | The same terminal and execution ID appeared through both connections. |
| Reach the owner gate | Regression exit 1 on the original code, suite exit 0 on the candidate, `await_owner` at version 16 |
| Make the temporary bridge unavailable during review | The last snapshot was stale and read-only. The client had zero deliveries, receipts, factory files and delivery evidence. |
| Restore connectivity, revoke access and remove enrollment | The gate and version were unchanged. The revoked client could no longer refresh. The destination still held exactly one job until teardown. |

The test simulated reply loss and an outage inside the temporary bridge. The SSH connections and terminal attachments used the two physical machines. It did not disable the Mac's network or interrupt other Herdr sessions. Local fault injection also covers a changed identity or protocol. See the [rerun instructions](../operations.md#remote-verification).

See [tests](../../test/integration/machine.test.ts), [ADR 0012](../adr/0012-machine.md) and [operations](../operations.md). Run `npm test` and `npm run typecheck`.

## Exit criteria

The two-machine trace satisfies the reconnect requirement. Access remains off by default. The owner must explicitly grant start permission on the destination.

Return to the [iteration index](../README.md).
