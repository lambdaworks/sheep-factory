# 0064 Run approved MCP servers through a broker on every machine

Proposed on 2026-12-28 for [Phase 50](../plans/50-mcp.md). Changes the MCP row in [spec 02](../specs/02-runtime.md). Extends [ADR 0049](0049-runner-requirements.md).

## Context

Open Factory lets workers declare `mcpServers`, keyed by the name the agent sees. Each entry is either a stdio `command` with `args` and `env` or a `url` with `headers`. Entries may carry `x-` keys. A worker inherits `workerDefaults.mcpServers` unless it declares its own map, which replaces the inherited one. Secret values never appear in factory files, and the spec defines no way to put a secret into a header.

A factory comes from the repository, so an entry is a command or a connection that would run with the owner's rights. A run executes on one machine, chosen by the owner or by placement ([ADR 0049](0049-runner-requirements.md)), and that machine runs every stage. Each stage runs Codex under `sandbox-exec` with no network except port 443 and no programs except Codex.

Tested on 2026-12-28: Codex 0.180 accepts a server per invocation with `-c mcp_servers.<name>.url=…` and a bearer token from an environment variable. It routes tool calls through `codex-code-mode-host`, which must be allowed to run, and refuses MCP calls in `exec` unless `default_tools_approval_mode="approve"` and `approval_policy="never"` are set. Pencil's MCP access is a stdio adapter that talks to the running app through a local socket. It has no URL mode. Two Pencil clients can edit different files at the same time.

## Decision

The factory file is the only configuration. Sheep Factory reads the standard entry and adds two `x-` keys:

- `x-herdr-tools`: the tools a worker may call. Required.
- `x-herdr-auth`: for a `url` server that takes an API token, the header, an optional scheme and the name of a secret listed in the worker's `secrets`.

A `url` server with OAuth needs no extra key. A command server receives every secret in the worker's `secrets` as an environment variable. Every listed secret must reach a server: a worker with only `url` servers may list only the secrets its `x-herdr-auth` entries name. Server names use letters, digits, dashes and underscores.

Each machine decides for itself whether it can run a server. It keeps, privately and per project:

- An approval bound to the digest of the effective entry: `command`, `args`, `env`, `url`, `headers`, `x-herdr-tools` and `x-herdr-auth`. An application update keeps the approval. Any change to the entry needs a new one.
- Credentials: OAuth tokens and secret values, never in Git.
- A probe result: Factory starts or connects to the server, initializes it, lists its tools and checks that every allowed tool exists.

A server is ready on a machine when it is approved, its credentials are present and its last probe passed. Probe at approval, when the panel refreshes readiness and before each stage that uses the server. Each machine reports readiness through the existing inventory. Placement chooses only machines where every server of the run's reachable workers is ready, and the destination checks again before it creates work and before each stage. A run that cannot be placed does not start and names the server and the machines.

The owner adds, approves and signs in to servers from Factory → MCP servers, which shows each server's state on every connected machine. The worker's Execution tab attaches servers the factory already has. A new server goes into `workerDefaults` when every worker may call it, or into each chosen `worker.md`. Approving or signing in for a remote machine uses the manage grant ([ADR 0039](0039-remote-control.md)). OAuth runs on the owner's Mac, and the destination receives the resulting credential over the manage channel and stores it privately.

For each stage that uses servers, the coordinator starts a broker process outside the worker sandbox. The broker starts each stdio server in the run's worktree or connects to each `url` server, adding its credential and refreshing OAuth tokens. It exposes every server as streamable HTTP on `127.0.0.1` at a random port, with a random token valid for that stage. It hides tools outside `x-herdr-tools` and refuses calls to them. It refuses arguments that name an absolute path or `file:` URI outside the worktree, including paths inside longer strings. It records every call in the stage evidence and stops its servers when the stage ends. The broker runs as a child of the stage worker, so canceling the stage's terminal stops it. It also stops when the worker exits.

A server that writes files works in the run's worktree. In the build stage, files a server changes inside the scope join the candidate with the worker's edits, and a change outside the scope stops the run for inspection. In other stages Factory discards server changes. A broker that cannot start a server ends the stage with a fixed message naming the server. Server error text appears only in the stage's terminal.

Codex receives `url`, `bearer_token_env_var`, `default_tools_approval_mode="approve"`, `enabled_tools` and `tool_timeout_sec` for each server, and `approval_policy="never"`. For stages with servers, the sandbox adds outbound TCP to the broker's port, `process-fork`, and running `codex-code-mode-host` from the same Codex release. Stages without servers keep the existing profile.

Factory offers servers to add from the MCP configurations of harnesses installed on the machine and lets the owner describe a custom one. Adding writes a standard entry with `x-herdr-tools` into the worker's `worker.md` through the ordinary factory save. Secret values found in an imported configuration become secret names, and their values are offered for private storage on that machine.

Keep rejecting MCP servers on checks, scorers and as automation overrides, and at the top level of `factory.yaml`, whose relation to `workerDefaults` the spec leaves open. An automation that targets a worker uses that worker's servers.

## Consequences

The file stays a plain Open Factory worker. Per-machine differences live on each machine, as secret values do. A machine without Pencil running in a logged-in session fails the probe and never receives a run that needs it. A tool call can change state outside the worktree, so a retried stage is not a clean replay. The review shows nothing about MCP. The call log stays in stored evidence. OAuth adds a browser sign-in and token refresh to Factory.
