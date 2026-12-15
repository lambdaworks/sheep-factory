# Iteration 04. Deliver one local patch through the CLI

[Documentation](../README.md) · Requires [03 Validate and snapshot a factory](../plans/03-import.md)

Complete a real bounded fix with independent checks and an owner decision.

## Scope

[Core execution and recovery](../specs/02-runtime.md) · [Data and command contracts](../specs/03-storage.md) · [Factory configuration and compatibility](../specs/04-factory.md) · [Delivery and owner review](../specs/05-delivery.md)

Requirements cover RUN-3, RUN-4, DATA-2, CFG-3, FLOW-1, FLOW-2, FLOW-3.

[ADR 0001](../adr/0001-desktop.md) · [ADR 0002](../adr/0002-storage.md) · [ADR 0003](../adr/0003-open-factory.md) · [ADR 0004](../adr/0004-execution.md) · [ADR 0005](../adr/0005-trust.md) · [ADR 0006](../adr/0006-gates.md)

## Implementation order

1. Create a temporary Git fixture with a retry bug and a trusted test command. Implement worktree ownership and immutable candidate capture.
2. Implement the delivery state transitions with a fake foreman, builder and reviewer. Persist results and gate versions.
3. Run checks in a disposable copy. Validate output identities and block unsafe acceptance.
4. Wire the Codex adapter after testing access restrictions. Start with a trusted fixture and an explicit local budget.
5. Implement accept, rework, exhausted, discard and cancellation. Preserve a local branch and make cleanup conservative.

## Acceptance checks

- [ ] Show the new test failing on the base and passing on the candidate. Verify the accepted tree matches the reviewed digest.
- [ ] Try a forged approval, a changed file, a missing check and a stale decision. Each must fail closed.
- [ ] Reach the attempt cap, cancel during a check and compare the original checkout before and after.
- [ ] Demonstrate that the worker cannot write the store or invoke owner commands.

## Exit criteria

One CLI delivery with recorded evidence. Disable real execution if isolation fails. Keep the fake workflow available for subsequent panel work.

Continue with [05 Review work inside Herdr](../plans/05-panel.md).
