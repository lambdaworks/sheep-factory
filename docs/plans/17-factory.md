# Iteration 17. Inspect a factory by stage

[Documentation](../README.md) · Requires [16 Review a factory change](16-improve.md) · [ADR 0018](../adr/0018-blueprint.md)

## Scope

[Factory](../specs/01-product.md#ui-5-factory) · [Panel bridge](../specs/03-storage.md#panel-bridge) · [Snapshot contents](../specs/04-factory.md#snapshot-contents)

Let the owner answer which worker acts at each stage, what instructions it receives, which checks must pass and which revision future runs will use. Keep editing in the original factory folder and retain the existing validation, binding, approval and undo operations.

## Implementation order

1. Read prompt origins from the pinned YAML. Expose the effective worker file, model, reasoning level, skill paths, stage inputs and outputs, scorer and check plan.
2. Group these by Scope, Build, Review and Owner. Show the configured stage names and distinguish shared skills from worker overrides.
3. Open a read-only file in context. Check the project, revision and path on return and discard late responses after navigation.
4. Separate revision inspection from activation. Keep initial binding in Blueprint and display the active generation, other snapshots, decisions and undo in Revisions.

## Acceptance checks

- [x] The example foreman uses the shared retry skill. The builder links to its own retry override, worker instructions and file-backed prompt.
- [x] Build and Review show independent checks. Owner shows the decision prompt, response options, routing, threshold and scorer.
- [x] A source response for the wrong file cannot replace the reader. An individual read failure leaves the rest of the panel available.
- [x] Closing the reader returns to the selected stage. Selecting another revision clears stale content.
- [x] Previewing an earlier revision after approval leaves the approved candidate active. The new builder instructions remain readable on the approved revision.

## Verification

Run these separately on macOS with a graphical session.

```sh
npm run check
npm test -- test/live/panel-native.ts test/live/panel-live.ts
npm test -- test/live/panel-desktop.ts
```

The Desktop walkthrough uses a private installation and two disposable projects. It binds a starter, exercises delivery review, approves an offline benchmark, reads the revised builder skill and inspects the previous revision. The final CLI check verifies the active digest. It makes no paid model calls.

On 2026-12-16, formatting, lint and type checks passed. The native and Core run passed 124 tests and the Desktop walkthrough passed 123. Both included the same 122 offline tests. The [Build screenshot](../images/17-blueprint.png) shows the records fixture after approval at generation 2.
