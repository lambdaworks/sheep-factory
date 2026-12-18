# ADR 0021. Review suggested file permissions before delivery

Superseded by [ADR 0028](0028-task-intake.md). Accepted on 2026-12-16. Updates [ADR 0015](0015-review-run.md) and preserves [worker isolation](0005-trust.md).

## Context

Owners can describe a defect without knowing where its implementation lives or how to name a new test. Requiring file names on the first screen makes them investigate the repository before asking for help. Giving a delivery access to the whole tree would remove the owner's control over the patch.

## Decision

Default Codex drafts to Automatic. Request a proposal only when the owner selects **Suggest files**. Explain the cost and data sent beside the draft. The planner receives the task, acceptance criteria and a shortlist of file names from the selected commit. It runs in a separate scratch directory with the scope worker's model, reasoning level and stage budget. Core supplies the configured authentication method.

Show the reason, exact paths and new files before the owner starts a delivery or saves a paused schedule. **Edit files** carries the proposed paths into Restricted mode. Owners can select Restricted directly in Advanced settings. Local validation and manual review remain available without paying for a suggestion.

The proposal lives in the current draft. Store only the approved paths with the submitted task. Schedules reuse that list. Delivery scope, patch review and branch acceptance keep their existing checks.

## Consequences

- Ranking names by task terms and JavaScript or TypeScript extensions can miss a relevant file. Manual selection handles ambiguous results, large inventories and unsupported file names.
- Automatic selection adds one potentially billable request. Opening, editing or refreshing a draft never repeats it. If the response is lost the owner can explicitly try again or select files manually.
- A new commit or factory generation during planning invalidates the answer. A change of project clears the draft.
