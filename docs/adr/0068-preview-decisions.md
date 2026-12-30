# 0068 Keep screenshot evidence and revision choices together

Accepted on 2026-12-29. Extends [stage answers](0047-ordered-gates.md), [artifacts](0061-run-artifacts.md) and the [MCP broker](0064-mcp-servers.md).

## Context

A worker can inspect a design and still supply a hand-drawn approximation. The owner needs the image rendered by the design tool. Free text can also get committed as an answer to a question with only exact routes, leaving the owner unable to continue.

## Decision

The broker assigns stage-local IDs to PNGs returned by successful tool calls. A worker includes the ID in an artifact. Resolve it only in that stage's private directory. Validate dimensions, chunk checksums and pixel data, and discard metadata. Retain each selected image as a separate evidence object bound to the same decision as its report. Temporary design changes follow the ordinary worktree cleanup rules.

Pass the most recent root report's screenshots to subsequent root Codex workers as ordered image attachments. Include both the latest planning screenshots and build screenshots in review so the reviewer can compare them. Keep earlier rounds available in the run and preserve planning evidence across rework. A missing image cannot authorize a decision.

When every outgoing route compares the same gate to a literal, require a listed choice. Store feedback alongside the choice and include both in receipts, history, worker context and evidence. Only the choice determines the route. Exclude those explicit owner transitions from automatic repetition limits. Preserve the limits for unattended transitions.

## Consequences

The owner can revise a preview repeatedly without consuming a draft attempt. The worker must report missing assets or failed captures. Preview approval selects a direction. Final disposition still requires checks, independent review and a separate owner decision.
