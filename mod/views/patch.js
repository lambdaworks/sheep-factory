import { theme } from "herdr";
import { patchBlocks } from "./run-model.js";
import { chunkLines } from "../model.js";
import { row, stack, text, literalText, note, button } from "./shared.js";

const isTest = (file) => /\.test\.[cm]?js$/.test(file);

function code(rows, start = 0) {
  const t = theme();

  const colors = {
    header: t.muted,
    hunk: t.ansi4,
    added: t.ansi2,
    removed: t.ansi1,
    context: t.foreground,
  };
  const lines = stack().gap(0).py(6);
  for (const { kind, value } of patchBlocks(rows, start)) {
    const color = colors[kind];
    const content = text(value || " ", color, 12)
      .font_family("Menlo")
      .w_full()
      .flex_none()
      .px(12);
    if (kind === "added" || kind === "removed" || kind === "hunk")
      content.bg(color.slice(0, 7) + "16");
    lines.child(content);
  }
  return lines;
}

export function patch(v, body, r) {
  const t = theme(),
    view = v.run;
  if (!r.candidate) return;
  if (r.summary) body.child(text(r.summary));
  const actions = row();
  if (view.files.length) {
    actions.child(
      button("raw-diff", view.raw ? "Show by file" : "Full diff", (cx) => {
        view.raw = !view.raw;
        cx.notify();
      }),
    );
  }
  actions.child(note("Candidate " + r.candidate.digest.slice(0, 12)));
  body.child(actions);
  if (!view.files.length) {
    body.child(literalText("patch-" + view.key, r.candidate.diff));
  } else if (view.raw) {
    body.child(code(view.rows));
  } else {
    view.files.forEach((file, i) => {
      const open = view.file === i;
      const title = file.created
        ? isTest(file.name)
          ? "New test"
          : "New file"
        : file.deleted
          ? "Deleted"
          : "";
      const bar = row()
        .px(10)
        .py(6)
        .child(
          button("file-" + i, open ? "Hide" : "Show", (cx) => {
            view.file = open ? -1 : i;
            cx.notify();
          }),
        )
        .child(
          text(chunkLines(file.name, v.narrow ? 26 : 55).join("\n"))
            .font_family("Menlo")
            .flex_1(),
        );
      if (title) bar.child(note(title));
      bar
        .child(text("+" + file.added, t.ansi2, 12))
        .child(text("−" + file.removed, t.ansi1, 12));
      const card = stack()
        .gap(0)
        .rounded(8)
        .border_1()
        .border_color(t.border)
        .bg(t.background)
        .child(bar);
      if (open) card.child(code(file.rows, file.hunk));
      body.child(card);
    });
  }
}
