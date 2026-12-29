# 0066 Show shortcuts on buttons and confirm decisions with two presses

Proposed on 2026-12-29. Changes [UI-6](../specs/01-product.md#ui-6-projects-and-keyboard-navigation). Extends [ADR 0019](0019-project-navigation.md).

## Context

Panel shortcuts were listed only in the ⌘/ bar, so people did not find them. Review decisions had no shortcuts at all, because UI-6 said no shortcut submits a delivery or approves a change. A single key press that accepts a patch is easy to trigger by accident.

## Decision

- An action button shows its shortcut in muted text after the label, only while the action is available. Below 520 pixels the shortcut is hidden. Icon buttons and run tabs show it in the tooltip.
- ⌘1 to ⌘9 open the run tabs by position. ⌘E opens the rework reason and ⌘⌫ opens the discard reason. Both still need a reason and an explicit submit. In the reason form, Cancel shows Esc and the submit button shows ⌘↩ once the reason is valid. Typing the reason is the confirmation, so one ⌘↩ submits rework, exhaustion, discard or close.
- ⌘↩ arms **Accept** or **Start run** and outlines the button. A second ⌘↩ within 3 seconds acts. The armed state is bound to the review key, so new evidence disarms it, as do Esc, any other key and the timeout.
- A click still acts at once.
- No shortcut enables a schedule.
- The ⌘/ bar is unchanged. There is no separate guide for page shortcuts.
- **Accept locally** is renamed **Accept**. Status text still says "Accepted locally".

## Consequences

- Accepting with the keyboard takes two deliberate presses on the evidence on screen.
- Every new action button needs a decision about its shortcut. An action that changes state at once gets none, or two presses.
