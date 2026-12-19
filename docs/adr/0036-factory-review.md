# 0036 Show the scope of a factory change

Accepted on 2026-12-18. Extends [0033](0033-project-sidebar.md) and [0026](0026-inline-factory-editing.md).

## Context

A prompt belongs to a stage. Several stages can share a worker, and several workers can inherit a skill. An inline model picker on a stage obscured which other stages would change. A revision can also be active more than once. Grouping the history only by file digest obscured which generation a schedule used.

## Decision

Use the Factory views F01–F21 in [design.pen](../design.pen). Keep assignment, prompt and output on the stage. The model summary opens the assigned worker, where its uses are visible. Each skill opens the definition that the worker actually receives. Identify which workers inherit a shared edit.

Show a footer when there are edits. A saved draft can still have validation errors. Keep the save indicator separate from the correction and disable review until validation succeeds.

If the saved draft token changes, preserve the local controls and show a comparison with their original values. Pause ordinary writes. A pending ambiguous save retains its receipt retry. Back returns to the local inputs. Only **Replace local edits with saved copy** loads the other copy. Local differences are for inspection only. Activation still requires the complete server comparison of the reviewed bytes against the current binding.

List generations in descending order using the binding and recorded switches. Rejections remain in decision history. A restore creates another generation even when it uses the same digest. Show the file list for every generation and offer restore only once per inactive revision.

## Consequences

This requires no new persistence or commands. Changes to shared definitions remain visible across sections. Existing deliveries keep their pinned revision. Previously pinned schedules remain stopped after a restore. File inspection and opening a restore preview leave the binding untouched.
