# 0043 Keep automation definitions separate from dispatch

Accepted on 2026-12-21 for [phase 39](../plans/39-automations.md). Partially supersedes [ADR 0039](0039-factory-compatibility.md).

## Context

A valid automation previously blocked an otherwise executable workflow, even when disabled. Authors need to review portable automation files on machines without an event provider.

## Decision

Resolve local automation targets and trigger declarations with the factory. Preserve authored bytes and pin the resolved definitions in the manifest. Keep malformed declarations and unresolved dependencies blocking. An unavailable event provider produces an advisory. Scope automation overrides to the definition so a manual delivery cannot acquire those settings.

Factory owns the definitions and their shared private draft. Work owns local authorization, occurrences and run history. A folder rename creates a distinct identity. No permission follows the rename.

## Consequences

The owner can review and activate an enabled definition without creating any work. Scheduled and event dispatch need their own admission checks in phases 40 and 41. Existing machine-local schedules are unchanged. Shared component resolution remains in phase 45.
