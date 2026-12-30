# 0069 Separate Herdr activity from project counts

Accepted on 2026-12-29. Amends [Herdr Spaces](0057-herdr-spaces.md).

## Context

The previous setting coupled local alerts to delivery totals and cross-project defect comparisons. New projects need visible decisions without opting into those comparisons.

## Decision

Store **Activity & notifications** per checkout on this machine. Enable it for new projects. Copy the previous counts setting on upgrade because an explicit opt-out and an unchanged default have the same stored value. Leave project counts unchanged. Keep both settings outside the factory revision.

## Consequences

The sidebar can show a badge and a local notification with the task title while counts stay private. Enabling alerts establishes a baseline. Existing decisions appear on the badge and only new decisions trigger notifications. Turning alerts off also disables direct navigation from an earlier alert.
