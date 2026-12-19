# 34 Align Setup and projects with the native panel designs

Follows [33 Improve](33-improve.md). The [design file](../design.pen) includes 15 states counting A02e. See [UI-1](../specs/01-product.md#ui-1-project-and-intake), [UI-6](../specs/01-product.md#ui-6-projects-and-keyboard-navigation) and [ADR 0038](../adr/0038-project-machines.md).

| Screen | Acceptance check |
| --- | --- |
| A01 · Basics | Check the local checkout, name, default model and thinking level. Start editing, import a folder or try the demo. |
| A02 · Workflow | Edit the assigned worker, model, thinking level, stage prompt and worker instructions. Share edits with the worker inspector. |
| A02a · Rework | Follow the return to Build. Edit the decision prompt and validate the attempt limit. |
| A02b · Blueprint | Open Source at the selected stage with surrounding YAML visible. |
| A02c · Stage prompt | Open the named prompt and return to its stage. |
| A02d · Invalid worker | Show the line and unique correction. Block Visual and review until the reference is valid. |
| A02e · Autocomplete | Complete a worker at the caret. Check Enter, Tab and Escape with the native action bindings. |
| A03 · Review | Check the workflow, settings and file changes before binding. |
| A04 · First run | Confirm activation and choose between editing the workflow and starting a run. |
| B01 · Machines | Inspect capacity and link a chosen enrollment to this checkout. Keep project search on the checkout button and ⌘K. |
| B02 · Snapshot | Inspect cached run IDs, states, age and refresh instructions. A changed enrollment invalidates an open snapshot. |
| B03 · Reconnecting | Keep decisions and recorded progress visible. Disable review until a successful refresh. |
| C01 · Advanced settings | Validate attempts and shadow threshold while retaining the Basics inputs. |
| C02 · Import | Preview the selected folder. Recheck the revision before importing. Back leaves the folder and private revisions unchanged. |
| C03 · Demo | Compare the two outcomes for the same nine recommendations. Return with no edits, runs or model calls. |

## Verification

Run `npm run verify` for the offline suite. On macOS, `npm run test:screenshots` captures A and C in a private Desktop window using the local starter and example factory. `npm run test:desktop` captures B with synthetic local status and includes the native autocomplete and delivery checks. The journeys write to `artifacts/screenshots/workflow-*` and `artifacts/screenshots/machines-*`. No SSH destination is required.

Reference captures at 820 × 700 include [Workflow](../images/34-workflow.png), [Machines](../images/34-machines.png) and [Demo](../images/34-demo.png).

On 2026-12-19, all 197 offline tests, seven private Desktop checks and the 29-frame setup and workflow journey passed. Visual comparison covered the 15 reference states at 820 × 700. The remote views used synthetic cached data. Native autocomplete tests dispatched the mapped actions. See [phase 35](35-visual-verification.md) for cross-size verification.
