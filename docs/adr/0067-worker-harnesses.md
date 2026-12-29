# 0067 Select a harness per worker and sign in on the execution machine

Accepted on 2026-12-29. Extends [worker isolation](0005-trust.md) and the [delivery contract](../specs/05-delivery.md#iteration-04-cli-contract).

## Context

Teams want to use their ChatGPT and Claude subscriptions across a single workflow. A factory is shared through Git. Each Mac has its own installed programs and accounts.

## Decision

Resolve the factory default and worker overrides at import. Accept four known harness types and keep credential selection out of repository files. A change of harness requires a model for that harness. A direct start checks its target. A workflow checks its foreman and reachable workers.

Delegate sign-in, sign-out and refresh to each installed CLI. Ask the CLI for local status in an offline worker home. Grant the trusted executable read access to its native account file through a temporary link. A provider file can contain several accounts. The grant covers the file, including those accounts. Claude Code may instead use its native macOS Keychain integration if accessible. Keep personal configuration, inherited API keys and other harnesses’ files outside that home. Persist only the access method and location for dispatch. Never copy credentials into Factory state. Retain the old private Codex profile path for already recorded runs.

For compatibility with existing Core installations, allow a configured Core key on a new run when there is no Codex account file. Block launch if a present file fails verification. Do not retry a failed subscription request with a key.

Pin each participating worker's executable path, version, authentication method, model and reasoning level in its run. Check the next worker before dispatch. Stop for inspection if its installed version or access method changes. Keep the selected provider's output behind the same stage schema, scope validation, checks and owner decision. Allow MCP only with the Codex broker. Keep model scoring and live benchmark trials on Codex.

## Consequences

Changing a factory never moves a credential between machines. Each harness has an independent sign-in, including Pi and OpenCode when both use ChatGPT. Local readiness cannot establish remaining subscription quota or provider access to a particular model. A runner must have the selected harness and account before accepting work. CLI output changes may require updating a parser and its fixtures.
