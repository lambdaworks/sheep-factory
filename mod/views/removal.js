import { theme } from "herdr";
import {
  button,
  heading,
  note,
  notice,
  path,
  row,
  stack,
  text,
} from "./shared.js";
import { rule } from "./workflow-ui.js";

export function dangerZone(v) {
  const s = v.state;
  return row()
    .justify_between()
    .child(
      stack()
        .gap(4)
        .flex_1()
        .child(text("Danger zone").font_medium())
        .child(note("Disconnect this project or delete its factory files.")),
    )
    .child(
      button(
        "remove-factory",
        "Remove factory…",
        (cx) => v.reviewRemoval(cx),
        "danger",
        s.pending || !s.online,
      ),
    );
}

function choice(v, mode, title, description) {
  const t = theme(),
    s = v.state;
  const selected = s.removal.mode === mode;
  const color = selected ? (mode === "delete" ? t.ansi1 : t.accent) : t.border;
  const radio = stack()
    .size(14)
    .rounded(7)
    .border_1()
    .border_color(color)
    .mt(3)
    .items_center()
    .justify_center();
  if (selected) radio.child(stack().size(8).rounded(4).bg(color));
  const content = row()
    .items_start()
    .flex_nowrap()
    .gap(10)
    .child(radio)
    .child(
      stack()
        .gap(4)
        .flex_1()
        .child(text(title).font_medium())
        .child(note(description)),
    );
  return button(
    "removal-" + mode,
    content,
    (cx) => {
      s.removal.mode = mode;
      cx.notify();
    },
    "",
    s.pending || (mode === "delete" && !!s.removal.review.issue),
  )
    .h(v.narrow ? 82 : 68)
    .py(8)
    .w_full()
    .justify_start()
    .border_1()
    .border_color(color)
    .bg(selected ? color.slice(0, 7) + "12" : t.surface)
    .accessibility_label(title + (selected ? ", selected" : ""));
}

export function removalDialog(v) {
  const s = v.state,
    { review, error, mode } = s.removal;
  const deleting = mode === "delete";
  const blocked = error || review?.blocked;
  const compact = v.narrow || v.panelHeight < 690;
  const body = stack()
    .id("factory-removal")
    .min_h(0)
    .flex_initial()
    .overflow_y_scroll()
    .gap(compact ? 10 : 14)
    .child(heading("Remove factory?"))
    .child(path(review?.directory ?? s.data.root, v.narrow));
  const box = stack()
    .w(Math.min(480, (v.panelWidth ?? 820) - 32))
    .max_h("90%")
    .gap(compact ? 10 : 14)
    .p(compact ? 16 : 22)
    .rounded(12)
    .bg(theme().surface)
    .border_1()
    .border_color(theme().border)
    .shadow_lg();
  const actions = row()
    .justify_end()
    .child(
      button(
        "cancel-removal",
        blocked ? "Close" : "Cancel",
        (cx) => v.cancelRemoval(cx),
        "",
        s.pending,
      ),
    );
  if (blocked) body.child(notice(blocked, "warning"));
  else if (!review) body.child(note("Checking files and active runs…"));
  else {
    body
      .child(
        text(
          "Both options pause schedules and event triggers on this Mac. Run history and saved revisions are kept.",
        ),
      )
      .child(
        stack()
          .child(
            choice(
              v,
              "disconnect",
              "Disconnect factory",
              "Keep all files in the repository. You can reconnect later.",
            ),
          )
          .child(
            choice(
              v,
              "delete",
              "Delete factory files",
              "Disconnect and remove the listed files from this checkout.",
            ),
          ),
      );
    if (review.issue) body.child(notice(review.issue, "warning"));
    if (deleting) {
      body.child(
        text("Files to delete · " + review.files.length).font_medium(),
      );
      const files = stack()
        .id("removal-files")
        .gap(5)
        .p(10)
        .rounded(6)
        .bg(theme().chrome)
        .max_h(compact ? 96 : 142)
        .overflow_y_scrollbar();
      for (const file of review.files) files.child(path(file, v.narrow));
      body.child(files);
    }
    actions.child(
      button(
        "confirm-removal",
        deleting ? "Delete factory files" : "Disconnect factory",
        (cx) =>
          v.submit(cx, {
            command: "removeFactory",
            mode,
            comparison: review.comparison,
          }),
        deleting ? "danger" : "primary",
        s.pending || !s.online,
      ),
    );
  }
  box.child(body);
  if (deleting && review && !blocked)
    box.child(
      notice(
        "Git staging stays unchanged. Untracked files may be lost.",
        "warning",
      ),
    );
  box.child(rule()).child(actions);
  return stack()
    .absolute()
    .inset_0()
    .items_center()
    .justify_center()
    .bg("#030509be")
    .on_mouse_down("left", (_, cx) => cx.stop_propagation())
    .child(box);
}
