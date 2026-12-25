# Working on Sheep Factory

Start with the row for your change. The [architecture map](docs/architecture.md)
traces a request through the implementation. The [implementation guide](docs/README.md)
links each plan to its specification, acceptance checks and decisions.

## Find the code and test

Paths in the last column are relative to `test/integration/` unless they start with `src/`.

| Change | Start here | Focused test |
| --- | --- | --- |
| CLI routing or JSON commands | `src/cli.ts`, `src/commands.ts` | `store.test.ts` |
| Core launch or recovery | `src/runtime/` | `src/runtime/recover.test.ts` |
| Transactions, leases, backup, migrations | `src/storage/` | `store.test.ts` |
| Identity, rebinding, machine capacity | `src/projects/` | `machine.test.ts` |
| Schedules or SSH destinations | `src/machine/` | `machine.test.ts` |
| Custom events or GitHub webhooks | `src/machine/events.ts`, `webhooks.ts` | `machine.test.ts`, `webhooks.test.ts` |
| Factory validation, starter, revision import | `src/factory/` | `factory.test.ts`, `panel.test.ts` |
| Supported Open Factory declarations | `docs/compatibility.md`, `src/factory/portable.ts` | `conformance.test.ts` |
| Delivery, cancellation or review | `src/delivery/engine.ts` | `delivery.test.ts` |
| Worker isolation or Codex | `src/delivery/isolation.ts`, `codex.ts` | `isolation.test.ts`, `codex.test.ts` |
| Desktop controller, views or bridge | `mod/main.js`, `mod/views/`, `src/panel/` | `panel.test.ts`, `preflight.test.ts` |
| Write hooks | `src/delivery/hooks.ts`, `policy.ts` | `hooks.test.ts`, `execution.test.ts` |
| Metrics and scoring | `src/quality/` | `src/quality/report.test.ts`, `delivery.test.ts` |
| Discovery and threshold replay | `src/improve/` | `src/improve/replay.test.ts`, `improve-project.test.ts` |
| Pinned comparisons and activation | `src/benchmark/`, `src/activation/` | `benchmark.test.ts`, `improve-project.test.ts` |

## Choose verification by scope

During development, run the smallest checks that cover the change. Report what
passed and any relevant check you could not run. Retry only failed checks.

- For design-only edits, inspect the changed frames and check layout in Pencil.
  For Markdown-only edits, run `npm run check:docs`. Skip app tests for both.
- For code changes, use the focused tests above. Run one file with
  `node --test test/integration/panel.test.ts`. Use `--test-name-pattern` before
  the file to narrow it further. `npm test -- path` still runs the full offline suite.
- For UI changes, test the affected interactions and inspect the changed screens
  at relevant sizes. For shared components, include the affected consumers.
  Preview the suggested screens and sizes with `npm run test:visual -- --changed --list`.
  In a graphical macOS session, run `npm run test:visual -- --changed` if the list
  fits the task. When the checkout includes unrelated work, name the screens
  directly, e.g. `npm run test:visual -- F19 F20 820x700`. Add `--isolated` to
  diagnose state leaks. With no arguments the command runs the full matrix.
  Keep [baseline updates](docs/plans/35-visual-verification.md) explicit.
- For Core changes, run `npm run test:live`. For installation changes, check the
  installed overlay with `node --test test/live/panel-native.ts`.

Before committing or opening a pull request, run `npm run verify`. For changes
to native views or installation, also run `npm run test:desktop`. Before releasing,
run both suites and `npm run test:live`. Fix failures before proceeding.
SSH, external TLS and paid model checks are separate opt-ins. See [verification](README.md#verify).

## Develop

- Use npm and the Node version in `.nvmrc`. Run `npm ci` for a clean install.
  Node runs erasable TypeScript directly. Use explicit `.ts` extensions and type imports.
- Run `npm run doctor` to check local tools. Git, Command Line Tools and a working
  macOS sandbox are needed for the full offline suite.
- After changing `schemas/`, `vendor/open-factory/` or `src/panel/schema-check.ts`,
  run `npm run build:mod-check` and commit `mod/check.js`. `npm run check` fails when it is stale.
- Put focused tests beside the module as `*.test.ts`. Use `test/integration/` for
  cross-feature tests and `test/support/` for isolated checkout and Core fixtures.
- `npm run test:unit` and `npm run test:integration` run those groups separately.
  `npm run verify` runs Biome, source and docs checks, TypeScript and all offline tests.
- Do not add code comments. Lint rejects them. Record a non-obvious decision in `docs/adr/`,
  and check [ADR 0048](docs/adr/0048-code-comments.md) for notes on the symbols you change.
  After removing a comment run `npm run lint:prune`.
- When a contract changes, update its specification and tests. Record a changed
  architectural decision in `docs/adr/`. Keep private task data out of evidence.

## Invariants

- Use `store.projectRoot` for the checkout and `store.root` for private state.
  Scope project queries and receipts by `store.projectId`.
- Commit a claim before launching. Reconcile ambiguous launches by execution identity.
- A worker cannot issue owner commands. Bind approval to the exact reviewed evidence.
- Append migrations in `src/storage/database.ts`. Existing database versions use array order.
- Keep Desktop rendering in `mod/` and delivery rules in `src/delivery/`.
  Use the private Desktop test home for verification. Installing the personal panel changes user state.

## Herdr process management

Confirm the session with `test "${HERDR_ENV:-}" = 1`. When true, run persistent
project runtimes such as dev servers, preview servers and watchers in a dedicated pane.

1. Run `herdr pane split --current --direction right --cwd "$PWD" --no-focus`.
   Use `--direction down` for a narrow or tall pane. Read the new pane ID from JSON.
2. Use `herdr pane run <pane-id> "<command>"` to start the program.
3. Inspect with `herdr pane read` and `herdr pane wait-output`.
   Keep focus in the calling pane unless the user requests otherwise.

Use normal Codex execution outside Herdr and for builds, ordinary tests, short
commands and unrelated background tasks.

## Browser use

Use a browser only when the user explicitly requests it. Prefer APIs,
connectors and command-line tools.
