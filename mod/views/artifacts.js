import { div, image } from "gpui-kit";
import { settings, theme } from "herdr";
import { label } from "../model.js";
import { tab, workFooter } from "./work-ui.js";
import { button, literalText, note, row, stack, text } from "./shared.js";

export const darkTheme = () => settings()?.dark !== false;
export const previewKey = (r, item, dark = darkTheme()) =>
  JSON.stringify([r.runId, item.attempt, item.id, dark]);
export function openArtifact(v, r) {
  if (!v.run.artifact) return null;
  const image = v.run.files[v.run.file]?.preview;
  return image?.id === v.run.artifact
    ? image
    : r.artifacts?.find((item) => item.id === v.run.artifact);
}

function origin(item) {
  return item.path
    ? "In the patch"
    : "From " + label(item.stage) + "  ·  Attempt " + item.attempt;
}

function picture(v, item, preview, full) {
  const t = theme();
  const width = Math.max(
    160,
    (v.panelWidth ?? 820) - (v.narrow ? 72 : full ? 256 : 288),
  );
  const height = full ? Math.max(200, (v.panelHeight ?? 700) - 310) : 220;
  const scale = Math.min(
    full ? 2 : 1,
    width / preview.width,
    height / preview.height,
  );
  const light = item.type === "svg" || !darkTheme();
  return row()
    .w_full()
    .flex_none()
    .justify_center()
    .p(full ? 20 : 12)
    .rounded(6)
    .bg(light ? "#ffffff" : "#161618")
    .border_1()
    .border_color(t.border)
    .child(
      div()
        .flex_none()
        .w(Math.max(1, Math.round(preview.width * scale)))
        .h(Math.max(1, Math.round(preview.height * scale)))
        .child(image(preview.path).size_full())
        .accessibility_label(item.description),
    );
}

function sourceView(item, preview, full) {
  const lines = preview.source.split("\n");
  const shown = full ? lines : lines.slice(0, 12);
  const group = stack().child(
    literalText("artifact-source-" + item.id, shown.join("\n")),
  );
  if (shown.length < lines.length)
    group.child(note("Open to see all " + lines.length + " lines."));
  return group;
}

export function artifactContent(v, r, item, full) {
  const preview = v.previews?.get(previewKey(r, item));
  if (!preview || preview.loading) return note("Drawing preview…");
  if (preview.path) return picture(v, item, preview, full);
  const group = stack().child(
    note(preview.reason + (preview.source ? " Here is the source." : "")),
  );
  if (preview.source) group.child(sourceView(item, preview, full));
  return group;
}

export function openImageButton(v, item) {
  return button("open-artifact-" + item.id, "Open", (cx) => {
    v.run.artifact = item.id;
    v.run.artifactSource = false;
    v.run.saved = "";
    cx.notify();
  }).accessibility_label("Open " + item.name);
}

export function artifactCard(v, r, item, asked = false) {
  return stack()
    .w_full()
    .gap(10)
    .child(
      row()
        .flex_nowrap()
        .child(
          stack()
            .gap(2)
            .flex_1()
            .child(text(item.name).font_semibold())
            .child(
              note(
                asked
                  ? item.description
                  : item.description + "  ·  " + origin(item),
              ),
            ),
        )
        .child(openImageButton(v, item)),
    )
    .child(artifactContent(v, r, item, false));
}

export function artifactList(v, body, r) {
  for (const item of r.artifacts ?? [])
    body.child(
      artifactCard(v, r, item)
        .p(14)
        .rounded(9)
        .bg(theme().background)
        .border_1()
        .border_color(theme().border),
    );
}

export const artifactOrigin = origin;

export function artifactPage(v, body, r, item) {
  const preview = v.previews?.get(previewKey(r, item));
  if (preview?.path && preview.source)
    body.child(
      row()
        .gap(5)
        .children(
          [
            ["Preview", false],
            ["Source", true],
          ].map(([name, source]) =>
            tab(
              "artifact-" + name.toLowerCase(),
              name,
              (cx) => {
                v.run.artifactSource = source;
                cx.notify();
              },
              !!v.run.artifactSource === source,
            ),
          ),
        ),
    );
  body.child(note(item.description));
  if (v.narrow) body.child(note(origin(item)));
  body.child(
    preview?.source && preview.path && v.run.artifactSource
      ? sourceView(item, preview, true)
      : artifactContent(v, r, item, true),
  );
}

export function artifactActions(v, r, item) {
  const preview = v.previews?.get(previewKey(r, item));
  return workFooter(
    v,
    note(v.run.saved || "Saving a copy doesn’t change the patch."),
    row()
      .child(
        button(
          "save-artifact",
          "Save a copy…",
          (cx) => v.saveArtifact(cx, r, item),
          "",
          !(preview?.source || preview?.path) || !!v.run.saving,
        ),
      )
      .child(
        button(
          "close-artifact",
          r.pendingGate ? "Back to question" : "Back to run",
          (cx) => {
            v.run.artifact = null;
            cx.notify();
          },
          "primary",
        ),
      ),
  );
}
