# Iteration 01. Recover one Core job

[Documentation](../README.md) · Start here

Recover the same harmless job after a lost launch response.

## Scope

[Core execution and recovery](../specs/02-runtime.md)

Requirements cover RUN-1, RUN-2, RUN-3.

[ADR 0001](../adr/0001-desktop.md) · [ADR 0004](../adr/0004-execution.md) · [ADR 0005](../adr/0005-trust.md)

## Implementation order

1. Create a minimal TypeScript CLI, test runner and temporary fixture directory. Keep the adapter behind an interface.
2. Record the installed Core version and actual command capabilities. Check dispatch, exact label lookup, wait, terminal opening and cancellation.
3. Build a fixture that writes a unique result after a delay. Save its launch intent locally before dispatch.
4. Simulate a lost response after Core accepts the job. Restart the CLI and attach by execution ID.
5. Add an adapter fake for zero matches, conflicting matches, blocked input, timeout and malformed output.

## Acceptance checks

- [x] Run the fixture twice with the same request ID. Count one terminal and one result.
- [x] Kill the observer while the fixture runs. Reattach after it exits and verify the exact result hash.
- [x] Confirm ambiguous matches cause inspection with zero further launches.

## Exit criteria

Verified on 2026-12-15 with macOS, Node 26.8.1 and Herdr Core 0.1.23. See the [recovery demo](../../README.md), [CLI](../../src/cli.ts), [adapter](../../src/runtime/core.ts), [fixture](../../src/fixture.ts) and [live test](../../test/live/core.ts).

## Capability report

| Capability | Verified command | Result |
| --- | --- | --- |
| Discovery | `hc --version` and per-command help | All required flags present. The CLI reports advertised capabilities separately from live checks. |
| Dispatch | `hc run --json --bg --no-parent --no-notify --outlive-parent --cwd DIR --label KEY=VALUE -- ...` | Returned a local terminal address. The fixture survived observer termination. |
| Exact lookup | `hc ls --json --all --label factory.execution=ID` | Returned the same terminal while live and after exit. |
| Identity | `hc get --json ADDRESS` | Supplied labels, working directory and argument vector omitted in part by the list response. |
| Observation | `hc wait --json --timeout 5 ADDRESS` | Wait signaled exit. The adapter rechecked the bound terminal before validating bytes. |
| Terminal opening | `hc attach --observe ADDRESS` | A separate TTY probe opened read-only and exited when the program finished. |
| Cancellation | `hc kill --json ADDRESS` | The second fixture stopped. A fresh lookup confirmed the terminal was finished. |

## Evidence and limits

- `npm run typecheck` passed. `npm test` passed six offline tests, including a six-process claim race.
- `npm test -- test/live/core.ts` passed all seven tests. The live run recovered terminal `t90` after observer termination. The observed SHA-256 was `f458ef7241e6a8f15e747a6814f2e6f1578159459bba65743bc5486ea42554db`. New executions generate different digests.
- [Offline tests](../../src/runtime/recover.test.ts) exercise ambiguous matches, blocked input, timeouts, conflicting identities, malformed results and changed files.
- This fixture uses an atomic local file claim. A crash between claim and dispatch can leave zero matches. Keep that request in inspection. Recovery depends on Core retaining the terminal record.
- The probe runs only the bundled fixture. Durable leases and event history belong to iteration 02. Real worker permissions and independent checks belong to iteration 04.

Continue with [02 Persist runs and decisions](02-store.md).
