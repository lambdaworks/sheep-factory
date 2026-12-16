# ADR 0012. Bind automation to a checkout and an owner account

Accepted on 2026-12-16 for local projects, scheduling and owner-controlled SSH access after the [two-machine verification](../plans/12-remote.md). Extends [ADR 0010](0010-expansion.md).

## Context and threat review

A path can point at a different repository after a move. Timers can race and remote replies can disappear after dispatch. A user with access to the destination owner account already has that owner's local CLI privileges. The bridge is for the same owner on two trusted machines. It provides no tenant boundary for shared accounts.

## Decision

Keep the stable database project ID across explicit same-volume moves that preserve the Git marker. Pause schedules and revoke bridge grants on a move. Count open deliveries including owner gates against a machine limit of two per Factory store. Serialize admission under SQLite's existing writer transaction.

Schedule daily wall times through a project-specific launch agent. Save paused. Pin the factory generation and revalidate the checkout at dispatch. A single request receipt identifies each delivery occurrence. An interrupted offline experiment requires inspection before a fresh experiment.

Use an existing, owner-configured SSH alias with strict host verification and batch authentication. Only invoke a fixed destination command. Never interpolate task data into shell arguments. The destination owner explicitly grants access to a bound project and supplies a random enrollment identity. Require both that identity and the project ID for all requests. Reject mismatched protocol versions, stale permissions and changed identities. Revoke on the destination to invalidate saved clients. Keep remote decisions and raw artifacts on the destination. An unreachable machine permits only cached reads. Never retry a launch locally.

## Consequences

A clone, new volume or replacement Git directory requires fresh setup. The picker and concurrency limit cover one shared local state directory. A remote identity is a revocable binding, not a replacement for authentication. Start access is off by default. A compromised owner account or trusted destination is outside this model. Review the remote task and exact allowed paths before sending. The CLI never delegates approval or merge authority.
