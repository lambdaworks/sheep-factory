import { theme } from "herdr";
import { coloredRows } from "./diff.js";
import { chunkLines } from "../model.js";
import { row, stack, text, literalText, note, button } from "./shared.js";

const isTest = (file) => /\.test\.[cm]?js$/.test(file);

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
    body.child(coloredRows(view.rows));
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
      if (open) card.child(coloredRows(file.rows, file.hunk));
      body.child(card);
    });
  }
}
