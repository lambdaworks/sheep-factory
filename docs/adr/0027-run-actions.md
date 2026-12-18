# ADR 0027. Name the two run actions

Superseded by [ADR 0028](0028-task-intake.md). Accepted on 2026-12-16. Updates the wording in [ADR 0021](0021-file-permissions.md).

## Context

The only way forward on an automatic draft was **Suggest files**. An owner who had already described the task could reasonably expect that button to be optional and look for a way to create a run.

## Decision

Use **Create run →** for every one-time draft. Explain that file review comes next and disclose the Codex request and potential charge in Automatic mode. Display **Start run** on the review screen. Show the current step on both screens. Daily schedules use **Review schedule →** and **Save paused schedule**.

## Consequences

An owner can find the next action without understanding file selection. The first step prepares an in-memory preview. Only the second step authorizes the displayed paths and creates a durable run or paused schedule. Existing validation, duplicate submission guards and the command protocol stay in place.
