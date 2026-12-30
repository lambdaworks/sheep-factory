# 0071 Let rework feedback extend the work scope

Accepted on 2026-12-30. Revises [ADR 0028](0028-task-intake.md).

## Context

The foreman selects writable paths once, before Build. In a live run it selected only the source file for a bug fix. The builder put the test inside that file, so the suite found no tests. The owner then asked for a separate test file, and the run failed because the new path was outside the scope.

## Decision

- When the owner requests rework, add the file paths named in the feedback to the scope. Apply the same path rules and the limit of 24. Ignore names that fail them. Runs with their own file declarations keep their limits.
- Ask the foreman to include a test file for bug fixes and whenever the task or instructions ask for one. Ask the builder to keep tests out of source files and to name any other path it needs in its summary.
- Name the rejected path when an edit falls outside the scope.

## Consequences

- Naming a file permits an edit, even in feedback such as "leave `notes.md` alone". The builder still reads the full feedback and the owner reviews the patch.
- Feedback that asks for a new file without naming it does not extend the scope.
- An empty suite keeps its **No tests found** label and can still reach owner approval.
