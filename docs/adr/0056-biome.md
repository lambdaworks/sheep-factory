# 0056 Check formatting and source rules with Biome and Oxc

Accepted on 2026-12-22. Extends [ADR 0048](0048-code-comments.md).

## Context

ESLint and Prettier parsed the same files in separate passes. Biome ran the combined check faster in a checkout trial. Its recommended rules added hundreds of unrelated findings, and organizing imports changed files that had no duplicate imports.

## Decision

Run [Biome](../../biome.json) once in `npm run check` with explicit rules and import boundaries. Leave import organization off. Keep separate lint and formatting commands for focused work. The generated Desktop bundle has its own byte comparison.

Use [Oxc](../../scripts/check-source.mjs) to count comments and reject duplicate imports that can be merged. Read the syntax tree only when a module occurs more than once. Allow separate type and value declarations and preserve namespace imports alongside named imports.

## Consequences

Run `npm run lint` for both sets of rules. Editor diagnostics from Biome alone omit comment counts and duplicate imports. When the source directories change, update the file selections in both checks.
