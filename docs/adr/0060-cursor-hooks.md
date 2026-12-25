# 0060 Run Cursor-format hooks in a sandbox

Accepted on 2026-12-25. Replaces the before-write policies in [0049](0049-runner-requirements.md). Extends [the trust boundary](0005-trust.md).

## Context

Open Factory defines how a factory declares hooks and leaves the file format to the runtime. It names `cursor` as an example. Sheep Factory supported only its own `sheep-paths-v1` format, a `policy.json` list of file names. No other tool reads it, and it could not inspect the content of a change.

## Decision

Remove `sheep-paths-v1`. Support `format: cursor`, where the hook folder contains a `hooks.json` and its scripts. Run command hooks for `preToolUse` once for each file a worker proposes to write or delete. Workers return a patch and have no other tools, so this is the only point where a hook can act. Block other events and prompt hooks before launch. Accepting them would suggest that they run.

This reverses the earlier refusal to run hook programs. Load the hook folder from the pinned commit, copy only that folder to a temporary directory and run each command under the macOS sandbox. It has no network, private files, credentials or checkout. A worker cannot change the hooks that judge its own patch.

Follow the Open Factory rules where they differ from the format. A failed hook denies the write if the source is `strict` or the hook sets `failClosed`. An invalid response counts as a failure, while Cursor always blocks on it. Deny a write when a hook returns `updated_input`, because applying the original would ignore the hook.

Keep reading `policyEvents` from older runs. Block a pinned revision that still declares the removed format and ask the owner to change it.

## Consequences

Hooks need macOS. The Linux demo blocks a factory that declares them. A script cannot read other project files, call a service or keep a log. Scripts written for Cursor that write to `/tmp` need to use `$TMPDIR`, which is deleted after the check. Adding an event requires a point in the delivery where Sheep Factory can enforce it.
