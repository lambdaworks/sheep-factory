# 0065 Let runs work on content repositories and design files

Proposed on 2026-12-29. Changes scope, checks and MCP rules in [spec 05](../specs/05-delivery.md) and [spec 02](../specs/02-runtime.md). Extends [ADR 0064](0064-mcp-servers.md) and [ADR 0063](0063-run-queue.md).

## Context

The first real factory outside code was a marketing repository. Workers write Markdown posts. A designer builds visuals in an encrypted Pencil `.pen` file through the pencil MCP server. The repository keeps its writing rules in `AGENTS.md`, `skills/` and guides next to the posts.

A run of that factory failed or ignored the repository in several ways. Each comes from a rule written for small Node repositories:

- Workers saw only the files the Foreman put in scope, and Codex runs in an empty folder, so `AGENTS.md` and the guides never reached them. Hidden folders such as `.claude/` could not be scoped at all.
- Every scoped file had to be UTF-8 text under 64 KiB. A committed `.pen` file stopped the stage, and a new one failed on rework.
- Scope refused `.png`, `.jpg`, `.gif` and `.pdf`. It refused names that start with `auth`, `secrets` or `tokens`, and names with characters such as `&`, `+` or `ü`.
- A lock or backup file written by a server, or a Finder `.DS_Store`, failed Build as a change outside the scope.
- The broker refused any tool call whose text contained something that looked like a path, such as `// comment`, `</div>` or `$9 /month`. Most Pencil `execute` calls were refused.
- A `node --test` check ran on every factory and could not be turned off. A symbolic link or submodule anywhere in the repository stopped a run before it started.
- One approval was stored per server name. Changing an entry broke runs that had already started on the old entry.
- Output buffers of 1 MiB and a 30-second readiness probe were too small for design tools.

## Decision

**Reference files.** Stages after scope receive `context.references`: committed text files to read and never edit.

- The Foreman lists up to 24 in a new optional `references` field. Hidden folders are allowed here, except `.git`.
- Every `AGENTS.md` and `CLAUDE.md` at the repository root, or in a folder above a scoped file, is added automatically.
- Each reference is at most 128 KiB, and all references together at most 384 KiB. Files over the limits, binary files and links are skipped. `context.skippedReferences` lists them.
- References never take a scope slot, and edits to them are refused because they are not in scope.

**Binary and large files in scope.** A scoped file that is binary or over 256 KiB is listed in `context.opaque` with its size, instead of stopping the stage. Workers change it only through an MCP server. A JSON edit to such a file is refused. The reviewer sees "Binary file changed" in place of a binary diff.

**Scope rules.**

- Committed files of any size can be scoped.
- Images and PDFs can be scoped.
- Sensitive names are matched exactly: `secrets.json`, `credentials.yaml`, `.env`, private keys and similar. Ordinary words like `auth/` or `tokens.css` are allowed.
- File names may use Unicode letters and digits, spaces and `. _ - @ ( ) & + , ' ! # = ~ %`.
- The Foreman's list of names grows to 1,000 and no longer favors JavaScript files. Guide files in `.claude/`, `.agents/`, `.github/` and `.cursor/` appear in it as reference candidates.

**Stray files.** Before collecting changes, Factory deletes ignored files and system files (`.DS_Store`, `._*`, `Thumbs.db`, `desktop.ini`) from the run's worktree. Factory folders ignore the same system files.

**Checks.** `checks: []` in `x-herdr` means no automated checks. Build goes straight to review, and Checks & review shows "No automated checks". `node-test` stays the only registered check. Symbolic links and submodules are allowed in the repository and left out of the check copy.

**MCP.**

- The broker checks only values that are paths: arguments with keys such as `path`, `file`, `uri` or `directory`, values that are a single path, and `file://` URIs anywhere. A path outside the worktree is still refused. Code and prose are no longer scanned.
- Approvals and probe results are stored per entry digest, so a run keeps working on the entry it started with.
- A non-build stage tells the worker that changes are discarded, and its summary names any discarded files.
- The probe waits 120 seconds, and the broker gives each server 180 seconds to start.

**Limits.** Codex output may be 64 MiB, Git output 256 MiB, and stage input and results 4 MiB each.

**Run start.** The New run screen no longer blocks a second run on This Mac. The queue decides when it starts. The MCP check there covers only servers used by this run's workers.

## Not decided here

These need their own decision because they change the safety model:

- **Workflow shape.** Allowing factories without a blueprint, early exits, retry loops from verification back to Build, or a gate not named `disposition`.
- **Persistent servers.** Keeping MCP servers running across the stages of a run, so a design tool keeps its open document.
- **Stage tools.** Giving analysis stages a read-only view of the whole repository instead of named references.
- **Factory parsing.** YAML anchors and aliases, more harnesses, harness `auth`, and secrets for workers without MCP servers.

## Consequences

- Content and design repositories can run, and repository rules reach every stage.
- A worker may now read hidden instruction files. Sensitive names and links are still refused, and nothing is sent that the Foreman or the repository root did not name.
- A factory can run with no automated checks. The owner's review is then the only gate, and the panel says so.
- Schema 30 rebuilds the MCP tables with the digest in the key.
- A binary change can't be reviewed as text. The owner opens the file in its tool from the run's worktree.
