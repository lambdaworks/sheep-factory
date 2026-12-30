# 35 Verify the native panel across window sizes

Follows [34 Setup and projects](34-setup-projects.md). Compare the native views with [design.pen](../design.pen) using the [responsive panel rules](../specs/01-product.md#ui-2-views).

## Focused checks

Run in a graphical macOS session. Each line printed before capture represents one private Desktop window. The runner reuses it for compatible screens and resets the panel between fixtures. Blueprints and gates, imports, runners, quality and the setup journey use their own fixture groups.

| Command | Scope |
| --- | --- |
| `npm run test:visual -- F19 F20 W02` | Three screens at 820 × 700 |
| `npm run test:visual -- W02 388x700 820x700` | One screen at two sizes |
| `npm run test:visual -- --changed --list` | Preview choices for staged, unstaged and untracked UI files without opening Desktop |
| `npm run test:visual -- --changed` | Capture the previewed selection. Explicit sizes override the defaults |
| `npm run test:visual -- F19 W02 --isolated` | Give each screen a fresh window and private home |
| `npm run test:visual -- W02 --foreground` | Bring the private window forward for debugging. macOS launches it in the background by default. |
| `npm run test:visual -- --list 820x700` | List all qualified IDs at one size |

The [selection rules](../../test/support/visual-plan.ts) map paths to representative screens. Shared layout changes cover all five widths. Narrower changes use the reference size or the widths most likely to expose layout issues. Unmapped panel files use a cross-section at the reference size. Check the list when other work is present. You can combine explicit IDs with `--changed`.

Use capture IDs from the list. A bare `F20` selects the Factory fixture and `C01` selects Imports. Use `workflow/F20` or `workflow/C01` to run the corresponding setup journey. Dependent frames replay the required interactions, including opening a menu before scrolling it. The setup journey advances through the last requested step. Only selected PNGs are saved. Earlier files from other runs stay in place.

## Visual baselines

Normal runs compare any existing local baselines. Use `npm run test:visual -- F19 --compare` to require one. The comparison requires ImageMagick 7 (`magick`). It compares the centered panel, excluding the surrounding desktop. A 2% color tolerance filters small rasterization differences. A change above 0.05% of panel pixels fails the check and writes a sibling `.diff.png`. Inspect the images for smaller differences such as punctuation or a thin border.

After reviewing an intentional change, `npm run test:visual -- F19 --update-baselines` captures the named screens again and replaces their local references only after all selected checks pass. This requires explicit IDs and cannot be combined with `--changed` or `--compare`. References live in the ignored `artifacts/screenshots/baselines/<size>/<section>/` folder. Keep the same display scale and theme when comparing. Time-dependent content, focus and temporary checkout paths can affect the result.

## Reproduce the full check

In a graphical macOS session, run `npm run test:visual`. The test changes the overlay in each private Desktop home and saves PNGs under `artifacts/screenshots/visual/<width>x<height>/<section>/`. Rerunning a size replaces its named screenshots. The personal panel keeps its configured dimensions.

| Requested overlay | Available panel | What to inspect |
| --- | --- | --- |
| 388 × 700 | 386 × 698 | [Navigation drawer](../images/35-drawer.png), compact toolbar, Source suggestions and menus |
| 522 × 600 | 520 × 598 | First rail width, [stage validation](../images/35-stage.png), short previews and machine dialogs |
| 770 × 700 | 768 × 698 | First expanded width, [worker skill source](../images/35-skill-source.png) and two-column workflow |
| 820 × 700 | 818 × 698 | Reference composition, typography, spacing, action placement and selected states |
| 1040 × 740 | 1038 × 738 | Wide editor, project switcher, results and review actions |

Run `npm run test:visual -- 520x600 768x700` for the drawer and rail immediately below the two sidebar transitions. Desktop uses one pixel per edge for the frame. Each journey checks the actual panel size to catch a host that clamps it. The offline workflow test also resizes the same view through 519/520, 699/700 and 767/768 available pixels and checks that expansion dismisses the drawer.

## Capture map

Each size covers 203 captures. Use the folder name when comparing repeated IDs.

| Folder | PNGs | Pencil reference or state |
| --- | ---: | --- |
| `workflow` | 37 | Discovery and empty folder setup, A01–A04 including A02a–e, C01–C03, L04a–j, edited setup review, live F19–F21, edited Build and two full-source error states |
| `machines` | 3 | B01–B03, including cached status and reconnect |
| `work` | 21 | W01–W21, including Inbox in the expanded, rail and drawer layouts |
| `factory` | 44 | F01–F21, then stage and settings validation, source errors and the scoped file menu from [phase 32](32-factory.md), repository changes and model search |
| `automations` | 11 | T01–T11 |
| `events` | 5 | E01–E05 |
| `blueprints` | 12 | P01–P12 |
| `gates` | 23 | G01–G23 |
| `runners` | 8 | R01–R08 |
| `imports` | 6 | C01–C06 |
| `improve` | 9 | I01–I09 |
| `evaluation` | 5 | V01–V05 correspond to E02–E06 in the [Phase 46 review file](../design-46.pen) |
| `navigation` | 11 | N01 captures the drawer or collapsed sidebar. N02–N03 cover project switching and cached status. N04–N07 correspond to Pencil N10, N08, N11 and N03a. N08–N11 cover Pencil N12–N15. |

For the remaining sidebar examples use W01 for N01/N04, F19–F20 for N02–N03, F02/F09/F07 for N06/N07/N09 and F30/F32/F31 for N03b–d. The narrow N01 capture in the navigation folder corresponds to Pencil N05.

## Review

Check that the active destination remains identifiable, controls stay inside the workspace, validation stays next to its field, and menus leave the relevant text visible. Longer content scrolls. Check that the action for the current step stays reachable. The automation verifies frame transitions, PNG output, dimensions and zero deliveries. Review captures without a baseline manually. A changed image alone does not establish fidelity.

The capture journeys use the local starter, the reminders example and synthetic activity, including cached remote data. The separate `npm run test:desktop` suite exercises real local edits, activation, review and keyboard action dispatch. No live SSH connection or physical keystrokes are required for the visual matrix.

## Verification on 2026-12-19

The pass corrected the narrow Source toolbar, clipped model menu, wrapping History title, machine details and the Add stage form opening below the diagram. Setup previews now reserve room for their own actions. Source shows a link from an override to its shared skill and signals when an error line is partly outside the editor.

With Node 26.8.1, `npm run verify` passed 197 offline tests, and `npm run test:desktop` passed eight private Desktop checks. The five default sizes and two boundary runs produced 721 PNGs, with 103 distinct images at each size. The additional 520 × 600 pass exposed a clipped model menu. The worker and stage fields now use the workspace width, and long worker model menus scroll. The reminders fixture revision was `8dfac6d86c81`.
