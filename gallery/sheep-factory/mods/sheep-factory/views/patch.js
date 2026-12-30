import { theme } from "herdr";
import { coloredRows } from "./diff.js";
import { artifactContent, openImageButton } from "./artifacts.js";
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
      const name = text(v.narrow ? file.name.split("/").at(-1) : file.name)
        .font_family("Menlo")
        .truncate()
        .tooltip(file.name);
      const counts = row().gap(7);
      if (file.binary) counts.child(note(file.preview ? "PNG" : "Binary"));
      else
        counts
          .child(text("+" + file.added, t.ansi2, 12))
          .child(text("−" + file.removed, t.ansi1, 12));
      if (title) counts.child(note(title));
      const toggle = button(
        "file-" + i,
        open ? "Hide" : "Show",
        (cx) => {
          view.file = open ? -1 : i;
          if (!open && file.preview) v.loadPreviews(cx);
          cx.notify();
        },
        open ? "link" : "",
      ).accessibility_label((open ? "Hide " : "Show ") + file.name);
      const bar = row().flex_nowrap().py(6);
      if (!open || v.narrow)
        bar.child(stack().gap(4).flex_1().child(name).child(counts));
      else bar.child(name.flex_1()).child(counts);
      if (!open) {
        body.child(bar.child(toggle));
        return;
      }
      if (file.preview) bar.child(openImageButton(v, file.preview));
      bar.px(12).child(toggle.bg(t.background).px(4));
      body.child(
        stack()
          .gap(0)
          .rounded(8)
          .border_1()
          .border_color(t.border)
          .bg(t.background)
          .child(bar)
          .child(
            file.preview
              ? artifactContent(v, r, file.preview, false)
              : coloredRows(file.rows, file.hunk),
          ),
      );
    });
  }
  body.child(actions);
}
