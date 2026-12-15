# Herdr Factory

A proposed local software factory for Herdr Desktop. The owner submits a task, watches workers in Herdr terminals and reviews a tested patch. A separate improvement loop compares changes to the factory before the owner activates them.

**[Start with the implementation guide](docs/README.md)** or open [iteration 01](docs/plans/01-core.md) to prove job recovery.

## Design

- [Product and panel](docs/specs/01-product.md) describes the owner workflow.
- [Factory configuration](docs/specs/04-factory.md) maps the design to [Open Factory Spec](https://github.com/warpdotdev/open-factory-spec) and includes the proposed blueprint.
- [Delivery](docs/specs/05-delivery.md) covers worktrees, checks, review and local acceptance.
- [Proposals and replay](docs/specs/07-improvement.md) explains how to evaluate a change.
- [Activation and rollback](docs/specs/08-revisions.md) defines what approval changes.

The implementation guide indexes all specifications, Mermaid diagrams, iteration plans and architecture decisions. The runtime and panel are planned.

## Run the synthetic experiment

```sh
node experiments/shadow.mjs
```

The [experiment](experiments/shadow.mjs) compares two invented histories. Both start with two flawed recommendations out of nine. Raising the threshold from 8.8 to 9.1 catches both defects in one history. In the other, it misses both and holds two good changes. The script asserts these outcomes without contacting Herdr or changing policy.
