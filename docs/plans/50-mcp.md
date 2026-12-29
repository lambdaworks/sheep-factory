# 50 Let workers use approved MCP servers on any machine

**Planned · 2026-12-28** · Follows [49 Review images and diagrams a run produces](49-run-artifacts.md)

Let a worker stage use the MCP servers its factory declares, on the owner's Mac or a connected machine, after the owner approves each server there, without loosening the worker sandbox.

[Runtime](../specs/02-runtime.md) · [Factory](../specs/04-factory.md) · [Delivery](../specs/05-delivery.md) · [Trust](../adr/0005-trust.md) · [Decision](../adr/0064-mcp-servers.md)

## Decision

The standard `mcpServers` entry is the only configuration. Each machine approves, signs in and probes on its own. A broker scoped to one stage connects Codex to the servers through one loopback port. See [ADR 0064](../adr/0064-mcp-servers.md).

## Scope

### Declaring servers

- Accept `mcpServers` on workers and `workerDefaults`, with `command` or `url` transport. Reject it on checks, scorers, automations and the top level of `factory.yaml`.
- Require `x-herdr-tools`, a non-empty list of tool names.
- Accept `x-herdr-auth: { header, scheme?, secret }` on `url` entries. `secret` must be in the worker's effective `secrets`. Reject other secret uses.
- Compute a digest of each effective entry for approvals.

### Adding servers

- **Add MCP server** on the worker's Execution tab lists servers found in installed harnesses: Codex, Claude Code (user, per project and the repository's `.mcp.json`), Claude Desktop, Cursor, Gemini CLI, opencode, Zed, VS Code and Windsurf. Show each server once with the harnesses that have it.
- **Custom** describes a command or URL server by hand.
- Before writing, probe the server and list its tools. The owner ticks allowed tools. Tools that reach the web or other files, such as `browser`, start unticked.
- Secret-looking `env` values and headers never go into the file. They become secret names, and the owner can store each value privately on this machine.
- Write the entry into `worker.md` through the ordinary private draft, review and save.

### Readiness on each machine

- States: **Ready**, **Not installed** (the probe could not start or reach the server), **Needs approval**, **Needs sign-in**, **Needs token**, **Machine unavailable**.
- Approve, revoke, sign in and set tokens on the Execution tab, with one row per connected machine. Remote rows use the manage grant.
- CLI: `factory mcp list`, `factory mcp approve NAME`, `factory mcp revoke NAME`, `factory mcp token NAME`, `factory mcp sign-in NAME`, `factory mcp import`.
- Each machine reports readiness through the inventory. Inbox notices when a connected machine or a factory change leaves a server unready.
- **Start run** stays disabled while no machine can run every server, with the reason beside it.

### Credentials

- OAuth follows the MCP authorization flow: protected resource and authorization server discovery, dynamic client registration, PKCE, a loopback redirect, token exchange and refresh. Sign-in runs on the owner's Mac. A remote machine receives the credential over the manage channel.
- API token values come from the owner or an import.
- Keep credentials in a private folder of the machine's store, mode 0700, files 0600. Never log them or pass them in arguments.

### Broker

- One process per stage that uses servers, started by the coordinator outside the worker sandbox and stopped when the stage ends, fails, times out or is canceled. A restarted coordinator stops leftovers.
- Start stdio servers in the run's worktree. Connect to `url` servers with streamable HTTP, adding the credential.
- Serve streamable HTTP on `127.0.0.1` at a random port with a random bearer token for the stage.
- Hide tools outside `x-herdr-tools` and refuse calls to them. Refuse arguments with an absolute path or `file:` URI outside the worktree, including inside longer strings.
- Record each call: server, tool, argument size and digest, duration, outcome, and the refused path when there is one.

### Codex and sandbox

- Pass per server: `url`, `bearer_token_env_var`, `default_tools_approval_mode="approve"`, `enabled_tools`, `tool_timeout_sec`. Pass `approval_policy="never"`.
- Add to the sandbox, only for stages with servers: outbound TCP to the broker port, `process-fork`, and running and reading `codex-code-mode-host` from the Codex binary's folder.

### Placement

- A run goes only to a machine where every server of its reachable workers is ready. The destination checks again before creating work and before each stage.

## Findings

Tested on 2026-12-28 with Codex 0.180.0, a fake MCP server and the Pen.app MCP server.

| Question | Result |
| --- | --- |
| Does `codex exec --ignore-user-config` use servers passed with `-c`? | Yes. It initialized the server, listed tools and called one. |
| Does the token work? | Yes. A wrong token got 401. |
| Can Codex reach a loopback port from the sandbox? | Yes, with `(allow network-outbound (remote tcp "localhost:PORT"))`. Other local ports stay blocked. |
| What else does Codex need? | `process-fork` and running `codex-code-mode-host`. `default_tools_approval_mode="approve"` and `approval_policy="never"`. |
| Does Pencil work without Claude Code? | Yes, through `~/.pencil/socket/pencil-desktop.sock`. It has no URL mode. It offers a `browser` tool. |
| Can two runs use Pencil at once? | Yes, each on its own file. Opening took over 62 seconds. |
| Can Pencil edit a `.pen` file in Factory's private folder? | Yes: open, edit, export PNG, save, close. |
| Which harness configurations exist on the test Mac? | Codex, Claude Code, Claude Desktop, Cursor, Gemini CLI, opencode and Zed. |

## Acceptance checks

- [x] A worker with a command or URL server validates. Missing `x-herdr-tools`, a server on a check or `x-herdr-auth` naming an undeclared secret is rejected.
- [ ] Add MCP server lists servers from every installed harness and writes a valid entry without secret values.
- [ ] A custom command and a custom URL server can be added.
- [ ] A run whose server is not ready on any machine does not start and names the server.
- [ ] Changing the entry needs a new approval.
- [ ] A fake stdio server and a fake URL server are reachable from a stage. Calls are recorded without argument contents.
- [ ] A fake OAuth server completes sign-in, refresh and a call. A fake token server receives its header.
- [x] A request without the stage's token is refused.
- [x] Stages without servers keep the existing sandbox profile.
- [x] A hidden tool and a path outside the worktree are refused.
- [ ] Canceling a stage stops its broker and servers.
- [ ] A remote machine reports readiness, accepts approval and a credential over the manage channel, and runs a stage with a server.
- [x] Runs and factories saved before this phase still open.

## Not included

MCP servers on checks, scorers and automations. Servers that only offer the legacy SSE transport. Choosing tools per stage.

## Verification

Run the unit and integration tests with fake stdio, URL, token and OAuth servers, then `npm run verify` and `npm run test:desktop`. In a graphical macOS session with Pencil open, run one social post end to end.

On 2026-12-28 `src/mcp/mcp.test.ts` covered validation, digests, the path guard, the broker's tool filter and call log, token and OAuth credentials, harness import and the Codex arguments. A real Codex 0.180.0 stage in the sandbox called a fake stdio server through the broker and recorded the call. Not yet verified: the panel flows on a desktop, a remote machine, the cancel path and a Pencil run.

## Design

Section **40 · MCP servers** on page **06 Factory** of [Pencil](../design.pen): F70 servers on each machine, F71 server detail, F72 to F76 the add flow (found in harnesses, custom server, tools and secrets, which workers, failed check), F77 the worker's Execution tab with **Use MCP server**, F78 a token for a remote machine, I12 the Inbox notice and W32 a stage whose server didn't start. W30, on page **05 Work**, shows New run waiting for approval.

**MCP servers** is a Factory destination in the sidebar, after Skills, with a dot when a server needs setup on a machine. Servers are added and managed there. Adding asks which workers may call the server: all workers writes `workerDefaults`, selected workers writes each `worker.md`. A worker that starts listing its own servers gets the inherited ones copied in, because its own list replaces the inherited one. The worker's Execution tab attaches servers the factory already has and removes them from that worker. Removing a server from every worker removes it from the factory.

Return to the [implementation guide](../README.md).
