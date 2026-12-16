# ADR 0019. Keep navigation local to the checkout

Accepted on 2026-12-16. Extends [ADR 0012](0012-machine.md) and [ADR 0014](0014-work.md).

The checkout confirmation step is superseded by [ADR 0020](0020-context.md).

## Context

Opening the project directory used the same navigation state as a delivery or comparison. A temporary visit could discard an in-progress review. A remote snapshot alongside local controls could also suggest that local commands targeted the remote machine.

## Decision

Present Projects over the current page. Search local roots and enrolled destination names and machines. Require a unique match for keyboard selection and explicit confirmation for a local checkout. Closing Projects rereads the underlying page.

Remember a small set of navigation fields in memory for each pair of project ID and canonical root. Include the section, selected run or comparison, applied Quality filters and Blueprint revision and stage. Return to a run tab only when its review identity still matches. Read the selected checkout again before restoring navigation. Discard editable fields, forms, approval requests and unsent feedback on a switch.

Open remote results in a separate read-only view. Pin the destination name, project ID and enrollment identity. Hide local actions and block mutation shortcuts. Reload only from the local cache. Keep the existing explicit CLI operation for contacting a destination.

## Consequences

The panel remembers a checkout only during its lifetime. A move requires fresh confirmation and navigation. Replacing an enrollment invalidates the open snapshot. Keyboard shortcuts are scoped to the panel and leave the desktop keymap unchanged.

[Panel specification](../specs/01-product.md#ui-6-projects-and-keyboard-navigation) · [Iteration 18](../plans/18-navigation.md)
