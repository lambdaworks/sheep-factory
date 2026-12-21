import { modelField } from "./model-picker.js";
import { starterIssues, invalidAttempts } from "../model.js";
import { theme } from "herdr";
import {
  stack,
  row,
  text,
  note,
  projectMark,
  button,
  field,
  fieldError,
  visibleFieldError,
} from "./shared.js";
import {
  title,
  label,
  icon,
  action,
  rule,
  link,
  attemptsField,
} from "./workflow-ui.js";

export function centered(body, card, width = 556) {
  body
    .child(stack().flex_1())
    .child(row().justify_center().flex_none().child(card.max_w(width).flex_1()))
    .child(stack().flex_1());
}

export function basics(v, body, locked) {
  const s = v.state,
    editor = s.editing ? v.factoryEdit.visual : null;
  const f = editor?.inputs ?? v.starter;
  if (!f) return body.child(note("Loading project…"));
  const folder = editor
    ? v.factoryEdit.destination
    : (f.destination ?? s.data.root + "/.factory");
  const issues = editor ? {} : starterIssues(f);
  const invalid = invalidAttempts(f.attempts) || Object.keys(issues).length > 0;
  const card = stack().gap(s.moreSetup && folder ? 9 : 16);
  const pair = () => (v.narrow ? stack().gap(12) : row().items_start().gap(16));
  const model = modelField(
    v,
    "Default model & thinking",
    f.model,
    { model: f.model.value().trim(), reasoning: f.reasoning.value() },
    {
      reasoning: f.reasoning,
      starter: !editor,
      width: 222,
      error: issues.model,
    },
  );
  card
    .child(
      stack()
        .gap(5)
        .child(title("Set up your factory", 28))
        .child(
          text(
            folder
              ? "Choose where to save your factory. You can edit the workflow next."
              : "You can edit the workflow in the next step.",
            theme().muted,
            15,
          ),
        ),
    )
    .child(
      pair()
        .mt(s.moreSetup ? 0 : 7)
        .child(
          field("Factory name", f.name, false, 40, {
            error: issues.name,
          }).flex_1(),
        )
        .child(v.narrow ? model : model.w(222)),
    );
  if (folder) {
    const selected = editor || f.destination;
    card.child(
      stack()
        .child(label("Factory folder"))
        .child(folderField(v, folder, locked, true))
        .child(
          selected && folder !== s.data.root + "/.factory"
            ? success("Folder is empty  ·  Ready for a new factory")
            : label(
                "Use the default or choose an empty folder in this project.",
              ),
        ),
    );
  }
  card.child(
    row()
      .child(
        link(
          "setup-advanced",
          (s.moreSetup ? "⌄   " : "›   ") + "Advanced settings",
          (cx) => {
            s.moreSetup = !s.moreSetup;
            cx.notify();
          },
          null,
          locked,
          theme().foreground,
        ),
      )
      .child(
        label(
          s.moreSetup
            ? ""
            : "·   " +
                f.attempts.value() +
                " attempts per task   ·   " +
                (f.threshold.value()
                  ? "Threshold " + f.threshold.value()
                  : "Scoring off"),
        ),
      ),
  );
  if (s.moreSetup)
    card
      .child(
        pair()
          .child(attemptsField(f.attempts).flex_1())
          .child(
            field("Shadow threshold  ·  0–10", f.threshold, false, 40, {
              error: issues.threshold,
            }).flex_1(),
          ),
      )
      .child(
        label(
          "The threshold affects recommendations. You still decide which patches to keep.",
        ),
      );
  else {
    const hidden =
      visibleFieldError(
        f.attempts,
        invalidAttempts(f.attempts) &&
          "Check maximum attempts in Advanced settings.",
      ) || visibleFieldError(f.threshold, issues.threshold);
    if (hidden) card.child(fieldError(hidden));
  }
  const alternatives = row().gap(v.narrow ? 9 : 18);
  if (!editor) {
    alternatives.child(
      link(
        "setup-import",
        "Import factory…",
        (cx) => v.chooseFactory(cx),
        "folder",
        locked,
        theme().muted,
      ),
    );
  } else {
    alternatives
      .child(
        link(
          "setup-saved",
          "Saved revisions",
          (cx) => v.navigate(cx, "Revisions"),
          null,
          locked,
        ),
      )
      .child(
        link(
          "setup-options",
          "More options",
          (cx) => v.navigate(cx, "Setup"),
          null,
          locked,
        ),
      );
  }
  card
    .child(
      row()
        .mt(s.moreSetup || folder ? 6 : 42)
        .child(icon("lock"))
        .child(
          label(
            folder
              ? "You’ll review the files before anything is written to this folder."
              : "You’ll review changes before saving to the repository.",
          ),
        ),
    )
    .child(rule())
    .child(
      row()
        .justify_between()
        .child(alternatives)
        .child(
          action(
            "create-and-review",
            "Set up workflow   →",
            (cx) => {
              if (!editor) return v.createFactory(cx);
              editor.pane = null;
              s.modelPicker = null;
              cx.notify();
            },
            locked || invalid,
          ).w(166),
        ),
    );
  if (!editor && s.data.revisions.length)
    card.child(
      link(
        "review-saved",
        "Resume saved workflow",
        (cx) => v.navigate(cx, "Blueprint", null, s.data.graph?.revision),
        null,
        locked,
      ),
    );
  centered(body, card);
}

export function ready(v, body) {
  const s = v.state;
  centered(
    body,
    stack()
      .gap(16)
      .child(projectMark(true))
      .child(title("Ready for your first run", 28))
      .child(
        text(
          "Describe one change for " +
            s.data.root.split("/").pop() +
            ". Codex will prepare a patch for you to review before anything is kept.",
          theme().muted,
          15,
        ),
      )
      .child(
        row()
          .child(icon("branch"))
          .child(
            label("Work stays on a local branch. Nothing is pushed.").flex_1(),
          ),
      )
      .child(rule())
      .child(
        row()
          .justify_between()
          .child(
            link(
              "edit-workflow",
              "Edit workflow",
              (cx) => v.navigate(cx, "Blueprint"),
              "visual",
              s.pending,
              theme().muted,
            ),
          )
          .child(
            action(
              "first-run",
              "+ New run",
              (cx) => v.navigate(cx, "New run"),
              s.pending || !s.online,
            ).w(156),
          ),
      ),
    514,
  );
}
function setupCard(heading, description) {
  return stack()
    .gap(16)
    .child(
      stack()
        .gap(6)
        .child(title(heading, 28))
        .child(text(description, theme().muted, 15)),
    );
}
function folderField(v, directory, locked, destination = false) {
  const t = theme();
  return row()
    .mt(destination ? 0 : 7)
    .px(14)
    .h(56)
    .flex_nowrap()
    .border_1()
    .border_color(t.border)
    .rounded(7)
    .child(icon("folder"))
    .child(
      text(
        directory
          ? directory.replace(/^\/Users\/[^/]+/, "~")
          : v.state.pending
            ? "Checking files…"
            : "Choose a factory folder",
      )
        .font_family("Menlo")
        .flex_1()
        .truncate()
        .tooltip(directory || "factory.yaml"),
    )
    .child(
      button(
        "change-folder",
        directory ? "Change…" : "Choose…",
        (cx) => v.chooseFactory(cx, destination),
        "",
        locked,
      ),
    );
}
function success(message) {
  const t = theme();
  return row()
    .flex_nowrap()
    .child(icon("check", t.ansi2, 14))
    .child(text(message, t.ansi2).flex_1());
}
export function compatibilityNotice(issue, editing = false) {
  const t = theme();
  const advisory = issue.code === "warning",
    unresolved = issue.code === "unresolved",
    invalid = issue.code === "invalid";
  const heading = invalid
    ? "Invalid definition"
    : unresolved
      ? "Unresolved import"
      : advisory
        ? "Warning"
        : "Source only";
  const color = invalid
    ? t.ansi1
    : unresolved || advisory
      ? t.ansi3
      : t.foreground;
  const header = row()
    .flex_nowrap()
    .child(
      icon(
        invalid ? "error" : unresolved || advisory ? "warning" : "info",
        color,
        16,
      ),
    )
    .child(text(heading, color, 14).font_semibold().flex_none());
  if (issue.file)
    header.child(
      row()
        .flex_1()
        .justify_end()
        .child(
          text(issue.file, t.muted, 12)
            .font_family("Menlo")
            .truncate()
            .tooltip(issue.file),
        ),
    );
  let message = issue.message;
  if (advisory) message += " You can continue setup without changing it.";
  else if (unresolved)
    message = editing
      ? "Resolve the shared dependency in this file to unlock Visual and review."
      : "Sheep Factory can’t load shared components offline. Resolve this import before review.";
  else if (
    issue.code === "unsupported" &&
    issue.file.startsWith("automations/")
  )
    message = editing
      ? "You can edit this draft. Visual and review are unavailable while the factory includes an automation."
      : "Even a disabled automation prevents Sheep Factory from running this factory. You can still edit a private draft.";
  else if (invalid && issue.field && issue.field !== "/")
    message = issue.field + " · " + message;
  return stack()
    .gap(6)
    .px(15)
    .py(13)
    .rounded(7)
    .bg(invalid || advisory || unresolved ? color.slice(0, 7) + "19" : t.raised)
    .child(header)
    .child(text(message, t.foreground, 14));
}
function importCard(v, locked) {
  const s = v.state,
    p = s.importPreview,
    t = theme(),
    directory = p?.directory,
    external =
      directory &&
      directory !== s.data.root &&
      !directory.startsWith(s.data.root + "/");
  const card = p?.empty
    ? setupCard(
        "This folder is empty",
        "There’s no factory.yaml to import. Use this folder for a new factory or choose a different folder to import.",
      )
    : setupCard(
        "Import an existing factory",
        "Choose a folder containing factory.yaml. Sheep Factory checks which files it can use before you continue.",
      );
  card.child(folderField(v, directory, locked));
  if (p?.empty) {
    card.child(
      stack()
        .gap(6)
        .px(15)
        .py(13)
        .rounded(7)
        .bg(t.raised)
        .child(
          row()
            .child(icon("info"))
            .child(text("New factory", t.foreground, 14).font_semibold()),
        )
        .child(
          text(
            "Start with three workers and a Node.js test step. You can edit the workflow before creating any files.",
            t.foreground,
            14,
          ),
        ),
    );
  } else if (p) {
    const count = (n, what) => n + " " + what + (n === 1 ? "" : "s");
    const issues = p.diagnostics ?? [];
    if (p.executable === false) {
      const workers = p.files.filter((path) =>
        path.endsWith("/worker.md"),
      ).length;
      const automations = p.files.filter((path) =>
        path.endsWith("/automation.md"),
      ).length;
      const imports = p.files.filter((path) =>
        path.startsWith("imports/"),
      ).length;
      if (p.valid)
        card.child(
          success(
            "Valid factory  ·  " +
              (automations
                ? count(workers, "worker") +
                  " and " +
                  count(automations, "automation")
                : count(p.files.length, "file")) +
              " found",
          ),
        );
      else if (imports && issues.some((i) => i.code === "unresolved"))
        card.child(
          success("Found factory.yaml and " + count(imports, "shared import")),
        );
    } else {
      const summary =
        count(p.workers, "worker") +
        " and " +
        count(p.prompts, "stage prompt") +
        " found";
      if (issues.length)
        card.child(success("Valid factory.yaml  ·  " + summary));
      else {
        card.child(success("Valid factory.yaml")).child(success(summary));
        for (const check of p.checks)
          card.child(success("Independent check configured  ·  " + check));
        if (!p.checks.length)
          card.child(label("No independent checks configured."));
      }
    }
    for (const issue of issues
      .filter((i) => p.executable !== false || i.code !== "warning")
      .slice(0, 3))
      card.child(compatibilityNotice(issue));
  }
  return card
    .child(
      row()
        .mt(v.narrow ? 8 : 58)
        .child(icon("lock"))
        .child(
          label(
            external
              ? "External files are read-only. Choose a folder in this checkout to activate a factory."
              : p?.empty
                ? "This folder stays empty until you confirm at the review step."
                : "You’ll review changes before saving to the repository.",
          ),
        ),
    )
    .child(rule())
    .child(
      row()
        .justify_between()
        .child(
          link(
            "exit-setup",
            "Back to setup",
            (cx) => v.setup(cx, null),
            "back",
            s.pending,
            t.foreground,
          ),
        )
        .child(
          action(
            "import-and-review",
            p?.empty
              ? "Use this folder  →"
              : p?.executable === false
                ? "Open source   →"
                : "Edit workflow   →",
            (cx) => {
              if (p.empty) {
                v.starter.destination = directory;
                return v.setup(cx, null);
              }
              return v.submit(cx, {
                command: "import",
                directory,
                revision: p.revision,
              });
            },
            locked ||
              !p ||
              (external && !s.data.activeRevision && p.executable !== false),
          ).w(166),
        ),
    );
}
export function factorySetup(v, body, locked) {
  if (v.state.setup === "import") return centered(body, importCard(v, locked));
  const { data, setup } = v.state;
  if (!setup && data.discovered?.length && !v.starter?.destination) {
    const many = data.discovered.length > 1;
    const card = setupCard(
      many ? "Choose a factory" : "Factory found",
      many
        ? "This project has several factory definitions. Choose one to review before importing."
        : "Review the factory in this project before importing it. Nothing runs until you set it up.",
    );
    data.discovered.forEach((directory, index) => {
      const relative =
        (directory === data.root
          ? ""
          : directory.slice(data.root.length + 1) + "/") + "factory.yaml";
      card.child(
        row()
          .flex_nowrap()
          .p(12)
          .rounded(7)
          .bg(theme().raised)
          .child(icon("folder"))
          .child(
            text(relative)
              .font_family("Menlo")
              .flex_1()
              .truncate()
              .tooltip(directory + "/factory.yaml"),
          )
          .child(
            button(
              "review-found-" + index,
              "Review",
              (cx) => {
                v.setup(cx, "import");
                v.submit(cx, { command: "previewImport", directory });
              },
              many ? "" : "primary",
              locked,
            ),
          ),
      );
    });
    card.child(rule()).child(
      row()
        .justify_between()
        .child(
          button(
            "setup-import",
            "Choose another folder…",
            (cx) => v.chooseFactory(cx),
            "link",
            locked,
          ),
        )
        .child(
          button(
            "setup-new",
            "Create a new factory",
            (cx) =>
              data.discovered.includes(data.root + "/.factory")
                ? v.chooseFactory(cx, true)
                : v.setup(cx, "new"),
            "",
            locked,
          ),
        ),
    );
    return centered(body, card);
  }
  basics(v, body, locked);
}
