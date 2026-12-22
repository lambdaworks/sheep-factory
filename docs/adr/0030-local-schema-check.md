# ADR 0030. Check schemas in the panel before saving

Accepted on 2026-12-18. Extends [ADR 0026](0026-inline-factory-editing.md) and [ADR 0029](0029-editor-schemas.md).

## Context

The YAML editor showed a problem only after an automatic save and a full resolve. That took one to two seconds after typing stopped, and it reported only the first problem. Desktop cannot run Node or `require()`. Its editor has no API for completions, inline markers or caret coordinates.

## Decision

Generate `mod/check.js` with `npm run build:mod-check`. It contains ajv validators precompiled from the pinned upstream schemas and the local schemas, the `yaml` parser and [the panel check](../../src/panel/schema-check.ts), bundled by esbuild into one ES module without `eval`. Commit the file. `npm run check` fails when it differs from a fresh build.

When a file opens, and 250 ms after the last edit, check that file locally. Check `factory.yaml` against the factory schema with `x-herdr` controls. Check worker and scorer frontmatter against their schemas. Check only YAML syntax in other YAML files. Report the first syntax problem, or every schema problem, with the line and a corrective message. When a `oneOf` fails, report only the alternative with the fewest errors. Desktop's editor cannot mark lines, so show one status line under the editor. It shows the problem on the caret's line, otherwise the count, with controls to step to the previous or next problem. Poll the caret every 200 ms because Desktop reports no caret movement. Mark affected files in the file list.

Saving still resolves the complete draft. The saved result remains the authority for references, topology, adapter rules and activation. The status line shows the saved diagnostic when the file has no local problems, including one in another file.

## Consequences

- Schema problems appear while the owner types, and all of them are listed. The local check never blocks saving or review.
- Parsing takes 10 to 20 ms in Desktop for the example factory, compared with under 1 ms in Node. The delay keeps it off individual keystrokes. Loading the 280 KB module adds no measurable startup time.
- Changing `schemas/`, the pinned upstream schemas or `src/panel/schema-check.ts` requires rebuilding the bundle. esbuild is a pinned development dependency.
- Completion stays in external editors. Suggestions in the panel can reuse the same schemas and status line later.
- Inline markers need an editor API from Desktop. The status line is the closest a mod can get without it.

[Editing a snapshot](../specs/04-factory.md#cfg-4-editing-a-snapshot)
