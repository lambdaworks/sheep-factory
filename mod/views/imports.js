import { button, field, note, notice, row, section, text } from "./shared.js";
import { title, rule } from "./workflow-ui.js";
import { triggerText } from "./automation-model.js";
import { unsaved } from "./draft-save.js";

const label = (pin) =>
  pin.alias +
  "  ·  " +
  pin.identity +
  " @ " +
  (pin.ref || "HEAD") +
  (pin.path ? "  /  " + pin.path : "");

export function sourcePicker(v, body, preview, locked) {
  body.child(
    note(
      "Choose a local Git checkout or mirror for each source. Only committed files are read. No network access is needed.",
    ),
  );
  for (const source of preview.sources ?? []) {
    const pin = preview.pins?.find((p) => p.alias === source.alias);
    const selected = preview.repositories?.[source.identity];
    body.child(
      row()
        .justify_between()
        .child(text(label(source)).flex_1())
        .child(
          button(
            "source-" + source.alias,
            selected ? "Change folder" : "Choose folder",
            (cx) => v.chooseSharedSource(cx, source.identity),
            "",
            locked,
          ),
        ),
    );
    if (selected) body.child(note(selected).truncate().tooltip(selected));
    if (pin)
      body.child(
        note("Pinned " + pin.commit + " · " + pin.files.length + " files"),
      );
  }
}

export function inheritedAutomations(body, form) {
  const origins = form?.components?.origins;
  let count = 0;
  for (const a of form?.automations ?? []) {
    const origin = origins?.find((o) => o.file === a.file);
    if (!origin) continue;
    count++;
    body.child(
      section(a.name + " · " + (a.enabled ? "Enabled" : "Disabled"))
        .child(note("From " + origin.parents.join(" → ")))
        .child(text(a.triggers.map(triggerText).join("  ·  ")))
        .child(
          note("Local overrides · " + (origin.overrides.join(", ") || "None")),
        ),
    );
  }
  return count;
}

export function sharedImports(v, body, control) {
  const s = v.state,
    d = v.factoryEdit,
    form = d.visual.form,
    directory = s.data.repository?.directory;
  const preview =
    s.importPreview?.directory === directory ? s.importPreview : null;
  const locked = !!(
    s.pending ||
    !s.online ||
    !directory ||
    d.saving ||
    d.token ||
    unsaved(d) ||
    d.source !== s.data.activeRevision
  );
  const pins = form.components?.pins ?? [];
  const add = d.newImport;
  const check = (cx, addition) =>
    v.submit(cx, {
      command: "previewImport",
      directory,
      ...(addition ? { addition } : {}),
    });
  function reset(cx) {
    s.importPreview = null;
    d.newImport = null;
    cx.notify();
  }
  body.gap(14).child(title("Shared imports", 18));
  if (locked && !s.pending)
    body.child(
      notice(
        "Open the active factory and finish local edits before checking imports.",
        "warning",
      ),
    );
  if (preview) {
    body.child(
      title(preview.addition ? "Add import" : "Check for updates", 16),
    );
    sourcePicker(v, body, preview, locked);
    for (const issue of preview.diagnostics ?? [])
      body.child(
        notice(
          issue.file + " · " + issue.field + " · " + issue.message,
          "warning",
        ),
      );
    const same = preview.revision === s.data.activeRevision;
    if (same) body.child(note("Already up to date."));
    if (!preview.sources?.length && !preview.diagnostics?.length)
      body.child(note("No imports found in this folder."));
    const actions = row().child(
      button(
        "cancel-import",
        add ? "Back" : "Cancel",
        (cx) => {
          s.importPreview = null;
          cx.notify();
        },
        "",
        s.pending,
      ),
    );
    if (preview.pins?.length && !same)
      actions.child(
        button(
          "review-import",
          "Review update",
          (cx) =>
            v.submit(cx, {
              command: "import",
              directory,
              revision: preview.revision,
              repositories: preview.repositories,
              ...(preview.addition ? { addition: preview.addition } : {}),
            }),
          "primary",
          locked,
        ),
      );
    body.child(actions).child(rule());
  } else if (add) {
    body
      .child(title("Add import", 16))
      .child(field("Alias", add.alias))
      .child(field("Import YAML", add.yaml, true, 140))
      .child(
        note(
          "The alias names the file under imports/. Choose the local Git folder in the next step.",
        ),
      )
      .child(
        row()
          .child(button("cancel-import", "Cancel", reset, "", s.pending))
          .child(
            button(
              "validate-import",
              "Check source",
              (cx) =>
                check(cx, {
                  alias: add.alias.value().trim(),
                  yaml: add.yaml.value(),
                }),
              "primary",
              locked,
            ),
          ),
      );
    return;
  } else {
    body
      .child(
        note(
          "Runs use the reviewed commits. Changes to a branch take effect after review and activation.",
        ),
      )
      .child(
        row()
          .child(
            button(
              "add-import",
              "+ Add import",
              (cx) => {
                d.newImport = {
                  alias: control(v, "", false, "tools"),
                  yaml: control(
                    v,
                    "source: acme/components@main\nworkers: {include: [builder]}\n",
                    true,
                  ),
                };
                cx.notify();
              },
              "primary",
              locked,
            ),
          )
          .child(
            button(
              "check-imports",
              "Check for updates",
              (cx) => check(cx),
              "",
              locked,
            ),
          ),
      );
  }
  if (!pins.length) body.child(note("No shared components in this revision."));
  for (const pin of pins) {
    const card = section(label(pin)).child(
      note(pin.commit).font_family("Menlo"),
    );
    for (const f of pin.files)
      card.child(note(f.path + " · " + f.digest.slice(0, 10)));
    card.child(
      button(
        "open-" + pin.alias,
        "Open " + pin.file,
        (cx) => v.editFactory(cx, pin.file),
        "",
        s.pending,
      ),
    );
    body.child(card);
  }
  for (const origin of form.components?.origins ?? []) {
    if (origin.file.startsWith("automations/")) continue;
    const w = form.workers.find((w) => w.file === origin.file);
    body
      .child(text(w?.name ?? origin.file).font_semibold())
      .child(note("From " + origin.parents.join(" → ")))
      .child(
        note("Local overrides · " + (origin.overrides.join(", ") || "None")),
      );
    if (w)
      body.child(
        note(
          [w.role, w.shared.harness.model, w.shared.harness.reasoningLevel]
            .filter(Boolean)
            .join(" · "),
        ),
      );
  }
  inheritedAutomations(body, form);
}
