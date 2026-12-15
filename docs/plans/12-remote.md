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

- [ ] Exercise a fake bridge before a two-machine test. Reject version mismatch, changed identity and revoked access.
- [ ] Lose the reply after remote creation. Reconnect by request ID and find exactly one job.
- [ ] Disconnect during review and verify no local launch, approval or artifact copy occurs.

## Exit criteria

A verified remote reconnect trace. Keep remote writes disabled until enrollment and adversarial identity tests pass. Removing a binding must leave remote jobs intact.

Return to the [iteration index](../README.md).
