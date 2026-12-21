import { Editor } from "gpui-base";
import * as host from "herdr";
import { button, icon, note, row, stack, text } from "./shared.js";
import { autocomplete, dismissCompletion } from "./autocomplete.js";
import {
  advance,
  margin,
  pitch,
  caretPoint,
  direction,
  segments,
  sourceLayout,
} from "./source-layout.js";

const zoom = () => Number(host.settings?.()?.zoom) || 1;
const clamp = (x, max) => Math.max(0, Math.min(x, max));

function viewport(v, file) {
  const { width, height } = v.sourceSize ?? { width: 572, height: 500 };
  const source = file.editor.value();
  if (file.layout?.source !== source || file.layout.width !== width)
    file.layout = sourceLayout(source, width);
  const layout = file.layout;
  const max = Math.max(0, layout.height - height);
  let offset = file.offset ?? 0;
  if (file.reveal !== undefined) {
    const y = caretPoint(layout, file.reveal).y;
    if (file.centerStage || y < offset || y + pitch > offset + height) {
      offset =
        y -
        (file.centerStage || file.showIssue
          ? Math.floor(height / (2 * pitch)) * pitch
          : y < offset
            ? 0
            : height - pitch);
      file.anchor = null;
    }
    if (v.sourceSize) {
      file.reveal = undefined;
      file.centerStage = false;
    }
  }
  file.offset = clamp(offset, max);
  return { ...layout, height, max, offset: file.offset };
}

export function scroll(file, view, y, cx) {
  const offset = clamp(y, view.max);
  if (file.offset === offset) return;
  file.offset = offset;
  file.reveal = file.showIssue = file.hoverIssue = file.anchor = undefined;
  dismissCompletion(file, cx);
  cx.notify();
}

function matchesWorker(name, value) {
  if (name.startsWith(value)) return true;
  if (name.length !== value.length + 1) return false;
  let i = 0;
  while (i < value.length && name[i] === value[i]) i++;
  return name.slice(i + 1) === value.slice(i);
}

function explanation(v, p, source) {
  const key = p.field?.split("/").at(-1);
  const value = /^\s*worker:\s*["']?([\w-]+)["']?\s*(?:#.*)?$/.exec(
    source,
  )?.[1];
  if (value && p.message === "Reference an existing worker.") {
    const names = v.factoryEdit.files
      .filter((f) => f.current !== null)
      .map((f) => /^workers\/([^/]+)\/worker\.md$/.exec(f.path)?.[1])
      .filter((name) => name && matchesWorker(name, value));
    return {
      title: "Unknown worker",
      message:
        names.length === 1 && names[0] !== value
          ? "Replace “" + value + "” with “" + names[0] + "” in " + p.file + "."
          : p.message,
    };
  }
  return { title: key ? "Invalid " + key : "Source error", message: p.message };
}

function hint(p) {
  return [p.file, "Line " + p.line, p.field, p.message]
    .filter(Boolean)
    .join(" · ");
}

export function diagnostics(v, file, problems, select) {
  const view = file.current === null ? null : viewport(v, file);
  // While typing, keep Review locked but never paint a stale row over new text.
  const local =
    file.pendingCheck && file.issues?.length && Date.now() < file.checkDue
      ? []
      : problems.filter((p) => p.file === file.path && !p.outside);
  const atCaret = (p) => local.includes(p) && p.line === file.cursorLine;
  const current = atCaret(problems[file.problemIndex])
    ? file.problemIndex
    : Math.max(0, problems.findIndex(atCaret));
  function jump(p, cx) {
    const destination = v.factoryEdit.files.find((f) => f.path === p.file);
    if (!destination || v.state.pending) return;
    if (p.outside || p.file !== file.path)
      v.state.fullSource = v.state.fullSource || !!v.state.data.activeRevision;
    select(v, cx, destination, p.line);
    destination.problemIndex = problems.indexOf(p);
    destination.showIssue = p.line;
  }
  let controls;
  if (problems.length) {
    const t = host.theme(),
      first = problems[0],
      n = problems.length;
    const label = row()
      .gap(6)
      .flex_nowrap()
      .child(icon("error", t.ansi1, 14))
      .child(text(n + (n === 1 ? " error" : " errors"), t.ansi1, 12));
    const arrow =
      view &&
      local.includes(first) &&
      direction(view.rows[first.line - 1], view.offset, view.height);
    if (arrow) label.child(icon(arrow, t.ansi1, 14));
    controls = row()
      .flex_nowrap()
      .flex_none()
      .gap(4)
      .child(
        button(
          "jump-to-error",
          label,
          (cx) => jump(first, cx),
          "link",
          v.state.pending,
        )
          .bg(t.ansi1.slice(0, 7) + "1c")
          .tooltip(hint(first))
          .accessibility_label("Go to " + hint(first)),
      );
    if (n > 1) {
      controls.child(note(current + 1 + " of " + n).ml(5));
      for (const [name, step] of [
        ["previous", -1],
        ["next", 1],
      ]) {
        const target = problems[(current + step + n) % n];
        controls.child(
          button(
            "problem-" + name,
            step === 1 ? "›" : "‹",
            (cx) => jump(target, cx),
            "link",
            v.state.pending,
          )
            .px(6)
            .tooltip(hint(target))
            .accessibility_label(name + " error"),
        );
      }
    }
  }
  const active = problems[current];
  const line = active && local.includes(active) && view?.rows[active.line - 1];
  const message =
    !v.state.data.activeRevision && line
      ? explanation(v, active, line.text).message
      : null;
  return { view, local, controls, jump, active, message };
}

function rail(file, { view, local, jump }) {
  const t = host.theme();
  const { rows, height, offset, max } = view;
  const bar = stack()
    .id("source-scrollbar")
    .relative()
    .gap(0)
    .w(12)
    .rounded(6)
    .bg(t.chrome)
    .on_window_mouse_move(({ position }, cx) => {
      if (!file.drag) return;
      if (Math.abs(position.y - file.drag.y) > 2) file.dragged = true;
      if (file.dragged)
        scroll(
          file,
          view,
          file.drag.offset +
            (((position.y - file.drag.y) / zoom()) * (height + max)) / height,
          cx,
        );
    })
    .on_window_mouse_up("left", () => {
      file.drag = null;
    });
  const parts = segments(rows, offset, height, local);
  for (const { first, end, visible, errors } of parts) {
    const issue = errors[0];
    const line = rows[first];
    const mark = stack()
      .w(issue ? 5 : 2)
      .rounded(1)
      .my(1)
      .flex_1()
      .bg(issue ? t.ansi1 : visible ? t.muted : t.border);
    const item = stack()
      .id(issue ? "problem-mark-" + issue.line : "source-line-" + (first + 1))
      .flex_1()
      .min_h(0)
      .items_center()
      .cursor_pointer()
      .on_mouse_down("left", ({ position }, cx) => {
        cx.stop_propagation();
        file.dragged = false;
        if (visible) file.drag = { offset, y: position.y };
      })
      .child(mark);
    item
      .on_click((_, cx) => {
        if (file.dragged) return;
        if (issue) jump(issue, cx);
        else scroll(file, view, line.top - height / 2, cx);
      })
      .tooltip(
        issue
          ? errors.map(hint).join("\n")
          : "Line " + (first + 1) + (end > first + 1 ? "–" + end : ""),
      );
    bar.child(item);
  }
  return bar;
}

function callout(v, view, p, line, x) {
  const t = host.theme(),
    { title, message } = explanation(v, p, line.text);
  const width = Math.min(view.width, 337);
  const y = line.top - view.offset;
  const box = stack()
    .id("source-correction")
    .absolute()
    .w(width)
    .left(clamp(x, view.width - width))
    .gap(6)
    .py(10)
    .px(12)
    .bg(t.raised)
    .rounded(8)
    .border_1()
    .border_color(t.input)
    .shadow_lg();
  if (y + pitch + 86 > view.height && y > view.height / 2)
    box.bottom(view.height - y + 5);
  else box.top(Math.max(0, y + pitch + 5));
  return box
    .child(
      row()
        .flex_nowrap()
        .child(icon("error", t.ansi1, 14))
        .child(text(title).flex_1().truncate())
        .child(note("Line " + p.line).font_family("Menlo")),
    )
    .child(text(message));
}

// FocusHandles must be created from an event, never while building a frame.
// Reuse the small set of handles for the visible inline buttons.
export function pollAlerts(v, file, cx) {
  const handles = (v.alertFocus ??= []);
  const lines = file.alertLines ?? [];
  let changed = false;
  while (handles.length < lines.length) {
    handles.push(cx.focus_handle());
    changed = true;
  }
  const focused = lines[handles.findIndex((h) => h.is_focused())];
  if (focused !== file.focusIssue) changed = true;
  file.focusIssue = focused;
  return changed;
}

// Repaint only simple single-line tokens. The native text stays selectable
// and the caret and selection background remain visible through the glyphs.
function errorInk(body, view, line, n, y, color) {
  const ink = (value, left) =>
    body.child(
      text(value, color, 13)
        .absolute()
        .left(left)
        .top(y)
        .font_family("Menlo")
        .line_height(pitch + "px")
        .h(pitch),
    );
  ink(String(n), view.gutter - 6 - String(n).length * advance);
  if (line.height !== pitch || !/^[ -~]+$/.test(line.text)) return;
  const token = /^\s*(?:[\w.-]+:\s+)?([\w.-]+:?)\s*$/.exec(line.text)?.[1];
  if (token) ink(token, view.gutter + line.text.lastIndexOf(token) * advance);
}

function highlights(v, file, body, { view, local, active, jump }) {
  file.alertLines = [];
  const t = host.theme();
  let popup;
  const issueLines = new Set(local.map((p) => p.line));
  if (
    !issueLines.has(file.cursorLine) &&
    file.focused &&
    view.rows[file.cursorLine - 1]
  ) {
    const line = view.rows[file.cursorLine - 1];
    body.child(
      stack()
        .absolute()
        .top(line.top - view.offset)
        .w_full()
        .h(line.height)
        .rounded(3)
        .bg(t.accent.slice(0, 7) + "17"),
    );
  }
  for (const n of issueLines) {
    const line = view.rows[n - 1];
    if (!line || direction(line, view.offset, view.height)) continue;
    const p = active.line === n ? active : local.find((p) => p.line === n);
    const y = line.top - view.offset;
    body.child(
      stack()
        .id("error-row-" + n)
        .absolute()
        .top(y)
        .w_full()
        .h(line.height)
        .rounded(3)
        .bg(t.ansi1.slice(0, 7) + "20"),
    );
    errorInk(body, view, line, n, y, t.ansi1);
    const end = view.gutter + line.text.trimEnd().length * advance;
    const beside =
      line.height === pitch &&
      end + 24 < view.width &&
      /^[ -~]+$/.test(line.text);
    const alert = button(
      "problem-open-" + n,
      icon("error", t.ansi1, 13),
      (cx) => jump(p, cx),
      "link",
      v.state.pending,
    )
      .absolute()
      .top(y)
      .left(beside ? end + 5 : 0)
      .px(0)
      .w(18)
      .h(pitch)
      .bg("#00000000")
      .accessibility_label(hint(p))
      .on_hover((over, cx) => {
        file.hoverIssue = over ? n : null;
        cx.notify();
      });
    const handle = v.alertFocus?.[file.alertLines.length];
    if (handle) alert.track_focus(handle);
    file.alertLines.push(n);
    body.child(alert);
    if (
      !file.completion &&
      (file.hoverIssue ?? file.focusIssue ?? file.showIssue) === n
    ) {
      const start = line.text.search(/[^\s:]+\s*$/);
      popup = callout(
        v,
        view,
        p,
        line,
        view.gutter + Math.max(0, start) * advance,
      );
    }
  }
  if (popup) body.child(popup);
}

export function sourceEditor(v, file, info) {
  const { view } = info;
  const body = stack()
    .id("source-viewport")
    .relative()
    .overflow_hidden()
    .flex_1()
    .min_h(0)
    .on_size_change((size, cx) => {
      if (size.width <= 0 || size.height <= 0) return;
      file.anchor = null;
      v.sourceSize = {
        width: size.width / zoom(),
        height: size.height / zoom(),
      };
      cx.notify();
    })
    .on_mouse_down("left", (_, cx) => {
      if (file.showIssue) {
        file.showIssue = null;
        cx.notify();
      }
    })
    .child(
      Editor.new(file.editor)
        .absolute()
        .top(-view.offset)
        .left(margin)
        .right(0)
        .h(view.height + view.max + pitch)
        .bg(host.theme().background),
    );
  function wheel({ delta }, cx) {
    scroll(file, view, file.offset - delta.y / zoom(), cx);
    cx.stop_propagation();
  }
  // Receive wheel gestures before the full-height native editor can eat them.
  body.child(
    stack().absolute().top(0).left(0).size_full().on_scroll_wheel(wheel),
  );
  highlights(v, file, body, info);
  const editor = row()
    .id("source-editor")
    .items_stretch()
    .flex_nowrap()
    .min_h(0)
    .flex_1()
    .gap(4)
    .on_scroll_wheel(wheel)
    .child(body)
    .child(rail(file, info));
  return file.path === "factory.yaml" || file.path.endsWith("/automation.md")
    ? autocomplete(v, file, editor, zoom)
    : editor;
}
