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

- [x] Show the new test failing on the base and passing on the candidate. Verify the accepted tree matches the reviewed digest.
- [x] Try a forged approval, a changed file, a missing check and a stale decision. Each must fail closed.
- [x] Reach the attempt cap, cancel during a check and compare the original checkout before and after.
- [x] Demonstrate that the worker cannot write the store or invoke owner commands.

## Exit criteria

Verified on 2026-12-16 with Node 26.8.1, Herdr Core 0.1.23 and macOS. The [CLI demo](../../README.md) uses deterministic scoping, edits and review with real Git, Core terminals and sandboxed Node checks. Isolation failure prevents dispatch.

## Verification

- `npm run typecheck` passed.
- `npm test -- test/live/core.ts test/live/delivery-live.ts` passed 62 tests. [Live delivery](../../test/live/delivery-live.ts) observed five separate dispatches, a failed regression on base `8dd578ec1807a73db9561f0499a33446269cf6b1`, a passing candidate and accepted tree `7d1bd25ad53cf2bd6b9c754f598595ba4478fd3b`. The base commit varies by fixture creation time. A second run terminated the observing CLI during a slow check, canceled the live Core terminal from another process and confirmed a clean checkout.
- [Delivery tests](../../test/integration/delivery.test.ts) cover rework, decision retries, branch collisions, changed files, missing objects, failed checks, blocking findings, the attempt limit, cancellation, recovery, backup and cleanup. They preserve the owner's staged and unstaged bytes.
- [Isolation tests](../../test/integration/isolation.test.ts) exercise denied reads, writes and process launches. Codex CLI 0.177.4 started under the API profile. A local executable exercised the adapter with a dummy key. The initial exercise used no live model. On 2026-12-16, `npm test -- test/live/codex-live.ts` passed with Factory ChatGPT sign-in and `gpt-6.2-sol`. The model scoped, implemented and reviewed the synthetic reminder patch. The new test failed on the original and passed after the edit. The exercise discarded the patch.

Continue with [05 Review work inside Herdr](../plans/05-panel.md).
