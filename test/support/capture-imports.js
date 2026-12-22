import { frame as factory } from "./capture-factory.js";
import { factoryDestination } from "./views/factory-navigation.js";
import { control } from "./views/visual-editor.js";
export const prefix = "C",
  count = 6;
export function frame(v, cx, n) {
  const s = v.state;
  Object.assign(s, {
    menu: null,
    editing: false,
    importPreview: null,
    importSettings: true,
    scoring: false,
    runnerSettings: false,
    workerExecution: false,
  });
  factory(v, cx, n === 6 ? 35 : 1);
  if (n === 6) {
    const r = s.factoryReview;
    r.repository.writes = 0;
    r.changes = [
      ["Shared/tools/revision", "83a436cf2e", "b38c76509e"],
      [
        "Shared/tools/source/workers/builder/worker.md",
        "Prefer small patches. {{additional_instructions}}",
        "Prefer tiny patches. {{additional_instructions}}",
      ],
      [
        "Effective/workers/builder/worker.md",
        "Prefer small patches. Follow the local conventions.",
        "Prefer tiny patches. Follow the local conventions.",
      ],
    ].map(([path, a, b]) => ({
      path,
      kind: "Modified",
      patch:
        "--- a/" +
        path +
        "\n+++ b/" +
        path +
        "\n@@ -1 +1 @@\n-" +
        a +
        "\n+" +
        b,
    }));
    return;
  }
  s.worker = "builder";
  const d = v.factoryEdit,
    directory = "~/Projects/reminders/.factory";
  s.data.repository = {
    directory,
    changed: [],
    saved: s.data.activeRevision,
    revision: s.data.activeRevision,
  };
  factoryDestination(v, cx, n === 4 ? "Workers" : "Settings");
  if (n === 2)
    d.newImport = {
      alias: control(v, "release"),
      yaml: control(
        v,
        "source: acme/components@main\npath: library\nbundles: [delivery]",
        true,
      ),
    };
  if (n === 3 || n === 5) {
    const sources = d.visual.form.components.pins;
    s.importPreview = {
      directory,
      sources,
      executable: false,
      repositories:
        n === 5 ? { "github:acme/components": "~/Projects/components" } : {},
      diagnostics: [
        {
          file: "imports/tools.yaml",
          field: n === 3 ? "/source" : "/automations",
          message:
            n === 3
              ? "Choose a local Git checkout or mirror for github:acme/components."
              : "No exported automations matched nightly in github:acme/components.",
        },
      ],
    };
  }
}
