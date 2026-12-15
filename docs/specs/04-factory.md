# Factory configuration and compatibility

[Documentation](../README.md) · [ADR 0003](../adr/0003-open-factory.md) · [ADR 0005](../adr/0005-trust.md) · [ADR 0006](../adr/0006-gates.md)

The reference is the [Open Factory v0.2.0 specification](https://github.com/warpdotdev/open-factory-spec/blob/main/SPEC.md) and its [JSON Schemas](https://github.com/warpdotdev/open-factory-spec/tree/main/schemas). Pin an immutable upstream commit and schema checksums during implementation. Record provenance and license with the fixtures. The links here follow the upstream main branch.

```mermaid
flowchart TD
    Tree[Factory tree] --> Parse[Parse YAML and Markdown]
    Parse --> Schema[Validate declared version]
    Schema --> Resolve[Resolve references and defaults]
    Resolve --> Graph[Validate graph and authority]
    Graph --> Local{Supported on this machine?}
    Local -->|Yes| Pin[Snapshot resolved inputs]
    Local -->|No| Stop[Explain unsupported field]
    Pin --> Run[Start run]
```

## CFG-1 Supported profile

| Declaration | First supported behavior |
| --- | --- |
| `factory.yaml` | Version 0.2.0, name, one declared repository, worker defaults and an explicit flat blueprint |
| `workers/<name>/worker.md` | Exactly one foreman, named builder and reviewer, local frontmatter and nonempty instructions |
| `stages/<name>.md` | Inline prompt or a file contained in the factory root |
| `skills/<name>/SKILL.md` | Snapshot shared skills and worker-local overrides before launch |
| `scorers/<slug>/scorer.md` | Add one task scorer in iteration 06, with separate scorer defaults |
| `benchmarks/<suite>/suite.yaml` | Add paired task suites in iteration 08, with pinned task files |
| `x-herdr` | Versioned local metadata for attempt limits, trusted check IDs and shadow threshold |
| Automations, webhooks, imported scopes, shared components, custom runners and hooks | Report unsupported until a dedicated adapter enforces their semantics |

The first delivery profile uses one builder stage and one gated review stage. Require the topology shown below. Accept equivalent names only if role bindings remain unambiguous. Report unsupported graphs separately from invalid upstream graphs.

## CFG-2 Validation order

1. Parse YAML as data. Reject duplicate keys, path escapes, symlink escapes and ambiguous resource identities.
2. Select schemas by declared version. Resolve references locally. Report file, field path, severity and corrective action for each failure.
3. Resolve worker defaults independently of scorer defaults. Require exactly one of `model` or `harness` in worker defaults. Apply upstream replacement, inheritance and null rules before checking local capabilities.
4. Resolve all worker, repository, skill, prompt and scorer references. Require the root worker to be the foreman. Reject `spawnableBy` with a blueprint.
5. Check reserved names, sibling edges and reachability of `end`. Preserve conditional edge order. Reject any route that bypasses the owner gate.
6. Validate effective permissions, supported execution options and trusted check bindings. Reject unknown `x-herdr` controls. Preserve unrelated extension metadata without granting capabilities.
7. Hash a canonical manifest of sorted relative paths, file hashes, resolved settings, adapter versions and trusted check identities. Store immutable content. A later edit requires another import.

An omitted network setting never expands machine permissions. An explicit deny policy requires enforceable isolation. Fail before worker launch if the machine cannot enforce a declaration.

## CFG-3 Blueprint excerpt

This excerpt omits factory metadata, repository bindings, worker defaults and worker files. The first implementation supplies a complete validated fixture. Herdr runs independent checks between the builder and reviewer.

```yaml
blueprint:
  worker: foreman
  start: { to: scope }
  stages:
    scope:
      worker: foreman
      prompt: State the expected behavior and a reproducible failing case.
      to: implement
    implement:
      worker: builder
      prompt: Reproduce the failure, add a regression test and fix the cause.
      outputs: Patch and reproduction steps.
      to: review
    review:
      worker: reviewer
      prompt: Check the patch against the reported failure and look for missed cases.
      outputs: Findings with supporting evidence.
      gates:
        disposition:
          prompt: Inspect the diff, independent checks and findings.
          outputs: Choose accept, rework with feedback, or discard.
      to:
        - stage: implement
          when: The owner requested rework.
        - stage: end
          when: The owner accepted or discarded the patch.
```

Same-worker stages use the enclosing session. A different worker receives a child run with explicit inputs and returns validated outputs. Keep gate answers separate from worker text. The [delivery rules](05-delivery.md) constrain edge selection.
