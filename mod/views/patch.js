import { Editor } from "gpui-base";
import { theme } from "herdr";
import { chunkLines, isTest } from "../model.js";
import { row, stack, text, note, button } from "./shared.js";

function code(v, file) {
  const t = theme();
  if (file.body.length > 100 || file.raw.length > 10000)
    return Editor.new(v.editors.file).min_w(0).h(320).bg(t.background);
  const lines = stack().gap(0).px(12).py(8);
  for (const line of file.body) {
    const color = line.startsWith("+")
      ? t.ansi2
      : line.startsWith("-")
        ? t.ansi1
        : line.startsWith("@@")
          ? t.muted
          : t.foreground;
    lines.child(
      text(
        chunkLines(line, v.narrow ? 36 : 85).join("\n") || " ",
        color,
        12,
      ).font_family("Menlo"),
    );
  }
  return lines;
}

export function patch(v, body, r) {
  const t = theme(),
    view = v.run;
  if (!r.candidate) return;
  if (r.summary) body.child(text(r.summary));
  const raw = view.raw || !view.files.length;
  if (raw) {
    body.child(
      Editor.new(v.editors.diff).min_w(0).h(340).rounded(8).bg(t.background),
    );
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
            if (!open) v.editors.file.set_value(file.raw);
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
      if (open) card.child(code(v, file));
      body.child(card);
    });
  }
  const actions = row();
  if (view.files.length)
    actions.child(
      button("raw-diff", raw ? "Show by file" : "Full diff", (cx) => {
        view.raw = !raw;
        cx.notify();
      }),
    );
  actions.child(note("Candidate " + r.candidate.digest.slice(0, 12)));
  body.child(actions);
}
