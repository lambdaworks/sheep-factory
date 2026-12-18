# ADR 0029. Describe local controls with JSON Schema and share them with editors

Accepted on 2026-12-18. Extends [ADR 0022](0022-factory-editor.md).

## Context

Owners edit factory YAML in their own editors before an import. The upstream Open Factory schemas allow any `x-` key, so editors could not complete or check `x-herdr`. The factory and benchmark controls were validated by hand-written code and inline schema objects, which no other tool could read.

## Decision

Describe each `x-herdr` mapping in a local JSON Schema under `schemas/`. Each schema references the pinned upstream document for its file type and defines the controls under `$defs/controls`. The importer validates the controls with these definitions. A disallowed key, a missing required key, or a constant or registered value outside the profile reports `unsupported`. Any other failure reports `invalid`. An `errorMessage` annotation supplies the corrective action, and editors that support it show the same text.

`factory schemas DIR` copies the verified upstream schemas, their license and the local schemas into `DIR/.schemas/open-factory-<version>/`. It writes a first-line `yaml-language-server` comment into `factory.yaml`, each `suite.yaml` and each benchmark task. The comment uses a relative path so the folder works on any machine and in a shared repository. Running the command again replaces the bundle and the comments.

## Consequences

- Editors that use yaml-language-server complete fields and report schema errors offline. This was verified with yaml-language-server 2.0.0.
- Editors do not check Markdown frontmatter, references between files or the delivery topology. `factory validate` remains the complete check.
- The comment changes the YAML bytes, so the next import produces a new revision with identical settings. Owners who do not run the command see no change.
- A schema upgrade writes a new versioned folder. The previous folder remains until the owner deletes it.
- The check ID list in the schema must match the check registry. A test enforces this.

[Factory configuration](../specs/04-factory.md#editor-schemas)
