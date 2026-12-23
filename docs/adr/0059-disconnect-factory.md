# 0059 Disconnect a project without losing its history

Accepted on 2026-12-23. Extends [0057](0057-herdr-spaces.md) and [0041](0041-repository-factory.md).

## Context

The repository holds the definition. Each checkout also has a local binding, private run history and permission to trigger work. Removing files alone leaves that binding intact. Reusing the first activation generation after a reconnect could match a previous review or schedule.

## Decision

Use one project-scoped removal review for the Space menu and Settings. The default disconnect preserves repository files. The optional delete action lists paths from the last saved local manifest, including a saved revision that has yet to be activated. Allow deletion only when that manifest matches the files on disk. Protect unrelated files, the Git index and the checkout itself.

Verify the project, active and saved revisions, generation, destination and reviewed file contents again in the receipt transaction. Block removal while work is outstanding or a private draft still needs a decision. Disable schedules, revoke local event grants and retire pending triggers. For deletion, use the existing file save journal. After a crash, the receipt and disconnected folder identify a completed deletion. Without a receipt, restore the original files.

Retain a record of the prior folder and generation while disconnected. The sidebar suppresses the indicator even when the definition is still on disk. Setup discovers that folder again, including an untracked custom destination. Only a new import resumes a setup draft. Binding consumes the record and advances the generation. Stored revisions, run evidence and accepted branches survive both actions.

## Consequences

Removing a factory in one checkout leaves other machines alone. Reconnecting requires explicit activation and fresh permission for scheduled and event-driven work. A deleted definition appears as ordinary working tree changes where the files were tracked.
