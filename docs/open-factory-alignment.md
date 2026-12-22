# Open Factory alignment review

**Phases 36–40 and 42–47 implemented · Phase 41 local events implemented · Phase 48 implemented, real model run open · 2026-12-22**

The goal is for a teammate to clone a repository, inspect the same factory, edit its definitions and review the changes in Git. Executing that factory still requires approval on the machine that will run it.

This proposal follows [phase 35](plans/35-visual-verification.md). The findings below record the original baseline. See [phase 36](plans/36-compatibility.md) for the updated pin and inspection behavior. Take one phase at a time. The [current compatibility contract](specs/04-factory.md) and accepted decisions remain in effect until the corresponding work lands.

## What we verified

Reviewed Sheep Factory at `173fac8` against the [current Open Factory specification](https://github.com/warpdotdev/open-factory-spec/blob/main/SPEC.md) and [our pinned upstream revision](https://github.com/warpdotdev/open-factory-spec/blob/b1eb020dfc8de1c475c6bfdc8d2a9b6274370785/SPEC.md). Both say 0.2.0. The current text adds Git imports and changes how defaults can be supplied. A version string alone cannot identify the rules we tested.

| Finding | Reproduction and consequence | Plan |
| --- | --- | --- |
| Setup and edits stay private | [Create a starter](../src/factory/starter.ts#L150) in an empty project. The project stays empty. Import a tree, edit its name and [activate](../src/activation/manual.ts#L117). The active name changes while the original YAML stays byte-for-byte identical. A teammate cannot recover those edits from Git. | [37](plans/37-factory-root.md), [38](plans/38-factory-files.md) |
| External edits are invisible | Edit the bound YAML on disk. A fresh resolution produces another digest, but [factory status](../src/factory/revisions.ts#L149) reports no changed files because it compares two stored revisions. Reimporting an older tree can reverse panel edits. | [38](plans/38-factory-files.md) |
| Automations prevent import | Add a disabled automation with valid weekday cron frontmatter. The [resolver](../src/factory/resolve.ts#L432) rejects the directory before reading the file. A [test](../test/integration/factory.test.ts#L206) explicitly expects that rejection. | [36](plans/36-compatibility.md), [39](plans/39-automations.md) |
| Schedules are machine-local | The [calendar](../src/machine/calendar.ts) accepts one daily wall time and zone. The [scheduler](../src/machine/schedules.ts) stores task intent in SQLite. Neither reads a portable trigger or routes an incoming event. | [40](plans/40-cron.md), [41](plans/41-events.md) |
| Shared automations can disappear silently | Add `imports/shared.yaml` selecting a shared automation to an otherwise supported tree. The [manifest](../src/factory/resolve.ts#L477) keeps the same digest. An unresolved selection must produce a diagnostic even before a resolver exists. | [36](plans/36-compatibility.md), [45](plans/45-components.md) |
| Blueprint execution is narrower than the graph suggests | Two consecutive foreman stages resolve as [inline](../src/factory/resolve.ts#L356). The [stage dispatcher](../src/delivery/stages.ts) makes separate [ephemeral Codex calls](../src/delivery/codex-json.ts#L63). The graph also requires a linear route with one disposition gate. | [42](plans/42-blueprints.md), [43](plans/43-gates.md) |

The review used temporary projects for storage and resolution checks and inspected the execution code for session handling. The existing factory and machine suites passed 65 tests. This establishes current behavior only. Reproduce the baseline with `node --test test/integration/factory.test.ts test/integration/machine.test.ts` on a Mac with worker isolation available.

## Compatibility boundaries

Keep the [existing local profile](adr/0003-open-factory.md) explicit. Open Factory defines a directory containing `factory.yaml`. The directory name, Git workflow, private drafts and machine authorization are Sheep Factory choices. Provider event vocabularies and supported execution environments also depend on the runtime.

| Capability | Current coverage | Proposed treatment |
| --- | --- | --- |
| Configuration and workers | One local repository, Codex, worker defaults and worker overrides | Check the declared schema and resolved references independently of machine support. Preserve namespaced extensions. |
| Automations | Visual and Source editing, review, activation and authorized UTC schedules and local events | Local custom events and [GitHub verification](adr/0052-github-webhooks.md) are available. The owner [sets up the relay](webhook-relay.md). |
| Skills and prompts | Shared and worker-local standalone skills, inline and file prompts | Preserve precedence, files and relative references through edits. Report unsupported auxiliary resources. |
| Runners and governance | One machine per delivery, native macOS requirements and repository-backed write policies | [Capability table](specs/02-runtime.md#runner-and-hook-requirements). Additional platforms, setup and custom network policies need enforceable adapters. |
| Shared imports | [Owner-selected Git sources](adr/0050-shared-components.md), pinned definitions, local overrides and reviewed refresh | Hosted components and model routers still require adapters. |
| Scorers and benchmarks | Task, stage and worker scorers. Paired offline comparisons of two revisions or two builder configurations | Decide on a live trial adapter before comparing models at a cost. |
| Blueprint execution | Ordered local routes, nested read-only scopes, verified session identity, ordered gates and targeted read-only reports | Keep final disposition separate from stage answers. |
| Delivery and history | Immutable revisions, owner decisions, check evidence and rollback | Preserve the exact version used by queued and running work across external edits and revisions. |

## Decisions and proposals

| Decision | Default or proposal | Why it matters |
| --- | --- | --- |
| Where do definitions live? | Use `.factory/factory.yaml` for new projects. Recognize an existing root-level `factory.yaml` or an explicitly chosen folder. Ask the owner to choose if ambiguous. | Existing factory repositories and monorepos can keep their layout. |
| What does Save do? | Autosave unfinished drafts privately. **Save & activate** writes the reviewed files and selects the verified snapshot for future work. **Save only** defers activation to History. Leave staging, commits and pushes to the owner. | Git can show the change before it affects future work. |
| What happens on external edits, restore or Improve approval? | Show disk, draft and active differences. Offer a reviewed write for restore and Improve. Compare changed or deleted files before saving and require explicit activation. | Private history may be newer than the imported source. |
| What belongs in Git? | Definitions, prompts, triggers, policies, secret names and portable evaluation fixtures. Keep credentials, grants, execution snapshots, evidence, cursors, receipts and drafts private. | A clone carries no machine permissions. Review task text before exporting it. |
| How should automations appear? | Author under **Factory → Automations**. Monitor runs, upcoming occurrences and local pauses under **Work → Schedules**. Keep existing schedules accessible during migration. | A shared enabled flag and permission to run on this machine have different owners. |
| Which triggers come first? | Begin with UTC cron and the foreman. Preserve local schedules that cannot be converted exactly. Start phase 41 with a local CLI event and decide how to receive authenticated webhooks. | A fixed UTC time cannot preserve every local daylight-saving schedule. |

## Proposed sequence

The first five phases address the two reported problems. Each plan has its own review question, scope, acceptance checks and verification steps. [Phase 37](plans/37-factory-root.md) covers reviewed creation, clone discovery and interruption recovery. [Phase 38](plans/38-factory-files.md) adds reviewed saves, detection of changes on disk and recovery of interrupted updates.

| Phase | Priority | Outcome |
| --- | --- | --- |
| [36 Pin the specification and separate validation from execution](plans/36-compatibility.md) | Critical | Distinguish invalid definitions, unresolved references and unavailable runtime capabilities. |
| [37 Discover and create a factory in the repository](plans/37-factory-root.md) | Critical | Discover definitions in a fresh clone and create new factories in a reviewed folder. |
| [38 Save reviewed files and detect repository changes](plans/38-factory-files.md) | Critical | Round-trip edits between Desktop and Git while keeping active runs pinned. |
| [39 Author and validate automation files](plans/39-automations.md) | Critical | Create a portable automation from Visual or Source without starting work. |
| [40 Dispatch UTC cron and migrate daily schedules](plans/40-cron.md) | Critical | Run each authorized occurrence once and retain local schedules that cannot convert safely. |
| [41 Route provider events and authenticated webhooks](plans/41-events.md) | High | Start with local custom events, then match authenticated provider events and prevent duplicate delivery. |
| [42 Execute blueprint branches and preserve sessions](plans/42-blueprints.md) | High | Follow ordered transitions and keep inline stages in the enclosing worker session. |
| [43 Support multiple gates and targeted entry](plans/43-gates.md) | High | Pause for named decisions and start work at an eligible worker or stage. |
| [44 Enforce runner and hook requirements](plans/44-runners.md) | High | Explain whether a machine can satisfy a factory’s effective execution policies. |
| [45 Resolve shared components and imports](plans/45-components.md) | High | Resolve selected components reproducibly and explain every unresolved reference. |
| [46 Expand scorer targets and benchmark variants](plans/46-evaluation.md) | Medium | Compare named configurations with reproducible task, stage and worker evidence. |
| [47 Verify end-to-end compatibility](plans/47-conformance.md) | High | Publish verified support and migration instructions for the chosen upstream pin. |
| [48 Compare configurations with live models](plans/48-live-trials.md) | Low | Measure two builder configurations with authorized, token-limited model calls. |

## Review and verification

For each phase, agree on the scope, add regression fixtures for the observed gap and update the affected contract alongside the implementation. Record changed architectural decisions in a new [decision record](README.md#architecture-decision-records). Record verification results in the phase plan before marking any check complete. Separate unsupported capabilities from malformed files and preserve owner control over every execution path.

Return to the [implementation guide](README.md).
