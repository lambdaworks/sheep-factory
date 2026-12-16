# Iteration 19. Follow the active project

[Documentation](../README.md) · Requires [18 Project navigation](18-navigation.md) · [ADR 0020](../adr/0020-context.md)

## Scope

[Project entry](../specs/01-product.md#ui-1-project-and-intake) · [Factory](../specs/01-product.md#ui-5-factory) · [Navigation](../specs/01-product.md#ui-6-projects-and-keyboard-navigation)

Open directly in the focused checkout. Give new projects a dedicated setup page. Preserve the New run flow, local approval rules and the remote cache boundary.

## Implementation order

1. Resolve and verify a local project before restoring navigation. Discard stale reads on a context change.
2. Route unconfigured projects to setup, saved unbound projects to Visual and configured projects to Work or their saved view.
3. Place Factory between Work and Improve. Link the visual flow to the selected revision's YAML and history.
4. Remove routine refresh controls and timestamps. Keep automatic updates, the reconnect message and the immediate keyboard check.
5. Move revision metadata and the full file list into History. Preserve the selected revision when opening a file, YAML or Visual.

## Acceptance checks

- [x] The focused terminal takes priority over the active pane and space folder. A remote space never falls back to the local checkout.
- [x] A location change during a command leaves that command on its original checkout. A mismatched manual selection offers a return to the previous project.
- [x] Initial setup and project switches require no confirmation. The starter still requires explicit binding.
- [x] Switching from Visual to YAML and back retains the stage. Inspecting an older revision leaves the active digest unchanged.
- [x] A disconnect blocks mutations. A fresh read restores access without creating a second delivery.

## Verification

Run the graphical checks separately from the offline suite on macOS.

```sh
npm run check
npm test -- test/live/panel-live.ts
npm run test:desktop
```

The controller tests simulate focused locations and delayed commands. Desktop uses two disposable projects, a seeded remote cache and demo workers. It drives the panel through its controller without changing the user's Herdr workspace.

The [revision files screenshot](../images/19-files.png) shows the baseline import directory and the complete hash for an earlier revision. The [setup screenshot](../images/19-setup.png) shows an empty checkout. [Visual](../images/19-visual.png) shows the builder on the approved revision. [YAML](../images/19-yaml.png) shows a preview of the earlier revision while the approved revision remains active.

On 2026-12-16, formatting, lint and type checks passed. The npm suite passed 124 offline tests and one live Core test. The Desktop walkthrough and narrow rendering check both passed, for 127 distinct tests. A direct Node run lacked macOS worker isolation. The native checker and installer timed out under concurrent load and passed separately. The installed panel files matched the tested source.
