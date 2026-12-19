# 0038 Link enrolled machines per checkout

Accepted on 2026-12-19. Extends [0019](0019-project-navigation.md).

## Context

The Projects switcher searches all SSH enrollments on this Mac. The Machines dialog needs to show the copies a person associates with the open checkout. Local and remote project IDs differ, and unrelated checkouts can share a directory name.

## Decision

Keep enrollment and project links separate. The user selects an existing enrollment and explicitly links it. Verify its name, destination project and identity before recording the local association. Include the link and its request receipt in one transaction. Removing the enrollment deletes its associations. Reusing a name starts with no links.

Use the existing cached status for snapshots. Show run IDs and status because the bridge omits task text, patch contents and review evidence. Only an explicit terminal command contacts the remote machine. Review authority stays on that machine.

## Consequences

The migration leaves existing destinations searchable in Projects. Each checkout starts with an empty list of links. Linking requires no SSH activity and grants no new permissions. The current cache can be stale, so show its age and explain how to refresh it.
