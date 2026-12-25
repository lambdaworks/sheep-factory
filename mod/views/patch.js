import { theme } from "herdr";
import { coloredRows } from "./diff.js";
import { chunkLines } from "../model.js";
import {
  row,
  stack,
  text,
  literalText,
  markdown,
  note,
  button,
} from "./shared.js";

const isTest = (file) => /\.test\.[cm]?js$/.test(file);

export function patch(v, body, r) {
  const t = theme(),
    view = v.run;
  if (!r.candidate) return;
  if (r.summary) body.child(markdown("patch-summary", r.summary));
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
  if (!view.files.length) {
    body.child(literalText("patch-" + view.key, r.candidate.diff));
  } else if (view.raw) {
    body.child(actions).child(coloredRows(view.rows));
    return;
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
      const name = text(
        chunkLines(file.name, v.narrow ? 22 : 48).join("\n"),
      ).font_family("Menlo");
      const counts = row()
        .gap(7)
        .child(text("+" + file.added, t.ansi2, 12))
        .child(text("−" + file.removed, t.ansi1, 12));
      if (title) counts.child(note(title));
      const toggle = button(
        "file-" + i,
        open ? "Hide" : "Show",
        (cx) => {
          view.file = open ? -1 : i;
          cx.notify();
        },
        open ? "link" : "",
      ).accessibility_label((open ? "Hide " : "Show ") + file.name);
      const bar = row().flex_nowrap().py(6);
      if (!open) {
        body.child(
          bar
            .child(stack().gap(4).flex_1().child(name).child(counts))
            .child(toggle),
        );
        return;
      }
      bar
        .px(12)
        .child(name.flex_1())
        .child(counts)
        .child(toggle.bg(t.background).px(4));
      body.child(
        stack()
          .gap(0)
          .rounded(8)
          .border_1()
          .border_color(t.border)
          .bg(t.background)
          .child(bar)
          .child(coloredRows(file.rows, file.hunk)),
      );
    });
  }
  body.child(actions);
}
