# ADR 0005. Separate worktree edits and owner authority

Accepted on 2026-12-16 for iteration 04.

## Context

The builder edits project code. Project scripts and worker messages can contain instructions that should never authorize a decision.

## Decision

Use a private worktree per run on a trusted local project. Constrain worker writes and access to host services. Keep approvals, credentials, trusted check definitions and factory revisions under the coordinator's control. Fail closed on missing controls.

The first local profile supports trusted macOS checkouts. The coordinator alone applies structured file edits. Tests run in a disposable copy under Node permissions and a macOS sandbox. The check profile denies file writes, network, process creation and access to owner data. The Codex profile allows scratch files and outbound HTTPS. Each invocation uses a fresh home. Prefer an explicit worker API key from Herdr Core. Otherwise allow a ChatGPT session established by the owner through `delivery login` in a private Factory `CODEX_HOME`. Only the Codex profile gets access to that directory for sign-in and token refresh. Pin the authentication method when the run starts. Keep secrets out of run records and stage inputs. Probe the profiles before dispatch. An unavailable control blocks startup.

Accept an absolute file name only under the exact checkout root. Validate each component before converting it to a project-relative name. This preserves the same explicit list of allowed files when a worker runs in a detached worktree. Never expand a directory or wildcard into additional permissions.

## Alternatives considered

Sharing a personal Codex home would expose unrelated sessions and configuration to workers. A worktree alone shares Git metadata and host access. Running everything in a remote disposable VM would delay local use.

## Consequences

A ChatGPT user signs in separately for each Factory state directory. A backup restores run evidence without restoring the login. Restrict early use to reviewed code and enforce adapter permissions. No automatic publication. Revisit isolation before running external contributions or remote commands.

## Affected specifications

[Core execution and recovery](../specs/02-runtime.md) · [Data and command contracts](../specs/03-storage.md) · [Factory configuration and compatibility](../specs/04-factory.md) · [Delivery and owner review](../specs/05-delivery.md) · [Activation and rollback](../specs/08-revisions.md) · [Projects, schedules and remote execution](../specs/09-expansion.md)
