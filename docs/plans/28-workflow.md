# 28 Edit stages, workers and skills together

[Design lab L04a–L04j](../design.pen) · [Decision](../adr/0031-workflow-stages.md) · [Editor](../specs/01-product.md#ui-5-factory) · [Delivery](../specs/05-delivery.md#flow-1-candidate-lifecycle)

1. Show a stage path and an inspector. Keep Visual and YAML on one draft. Preview insertion between stages and let the owner cancel, add, undo or remove a step.
2. List each worker’s current assignments. Create a specialist or reuse an existing worker. Separate a stage’s prompt from the worker’s instructions and model.
3. Show worker skills, inherited skills and shared edits. Preview an override before saving it. Keep the shared version available.
4. Resolve the ordered graph and identify Build from the rework route. Preserve mandatory checks and capture read-only reports in the evidence digest.

## Acceptance checks

- Insert Verify after Build and assign Foreman. Editing Verify’s prompt leaves Scope unchanged. Editing Foreman affects both.
- Create Verifier and assign it to Verify. Confirm its worker file and skill override survive reopening, diff review and activation.
- Cancel a preview and check the draft is unchanged. Inspect the same graph in YAML. Remove Verify and check Build leads to Review again.
- Run a workflow with analysis on both sides of Build. Request rework. Confirm the planning report is retained and the verification report is regenerated.
- Exercise a narrow panel, keyboard cancellation and the model picker using the private Desktop test home.

Run `npm run verify` and `npm run test:desktop` on macOS. The focused tests are in `test/integration/workflow.test.ts`, `editor.test.ts` and `delivery.test.ts`.
