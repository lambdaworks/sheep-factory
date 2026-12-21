import { InputState } from "gpui-base";
import { frame as factory } from "./capture-factory.js";
import { frame as work } from "./capture-work.js";
import { queueCompletion } from "./views/autocomplete.js";
import { saveKey } from "./views/draft-save.js";
import data from "./data.js";

export const prefix = "N",
  count = 11;

export function frame(v, cx, i) {
  const s = v.state;
  Object.assign(s, {
    fullSource: false,
    picker: null,
    drawer: false,
    collapsed: false,
  });
  if (i <= 3) {
    work(v, cx, 1);
    if (i === 1) {
      if (v.panelWidth < 768) s.drawer = true;
      else s.collapsed = true;
    } else {
      const d = s.data;
      d.machine = "This Mac";
      const dest = {
        name: "studio",
        target: "mac-mini",
        projectId: "elsewhere",
        snapshot: {
          machine: "Mac mini",
          identity: "fixture",
          at: d.refreshed,
          runs: [],
        },
      };
      d.directory = {
        limit: 2,
        used: 1,
        projects: [
          {
            projectId: d.projectId,
            root: d.root,
            available: true,
            revision: d.activeRevision,
          },
          {
            projectId: "notes",
            root: "/tmp/notes",
            available: true,
            counts: 1,
            runs: 4,
            attention: 1,
          },
        ],
        destinations: [dest],
      };
      s.picker = { data: d };
      if (i === 3) v.showRemote(cx, dest);
    }
  } else if (i === 4) {
    factory(v, cx, 13);
    s.source = { loaded: true, path: "factory.yaml", revision: s.revision };
    v.source.set_value(
      data.draft.files.find((f) => f.path === "factory.yaml").content,
    );
  } else if (i === 5 || i === 6) {
    factory(v, cx, i === 5 ? 6 : 20);
    s.data.graph.revision = v.factoryEdit.source;
    s.fullSource = i === 6;
    v.editFactory(cx, i === 5 ? s.skill : "factory.yaml");
    if (
      i === 5 &&
      (v.factoryEdit.visual || v.factoryEdit.file.path !== s.skill)
    )
      throw Error("Expected skill source");
    if (i === 6) {
      s.menu = "file-selector";
      v.selectorSearch = InputState.new({
        value: "",
        placeholder: "Find file…",
      });
    }
  } else if (i === 7) {
    factory(v, cx, 20);
    const f = v.factoryEdit.file;
    const content = f.editor
      .value()
      .replace("      worker: builder", "      wo");
    const at = content.indexOf("      wo\n") + "      wo".length;
    f.editor.set_value(content);
    f.editor.focus();
    f.editor.set_selected_range({ start: at, end: at });
    v.factoryEdit.savedKey = saveKey(v.factoryEdit);
    queueCompletion(v, f, cx);
  } else {
    factory(v, cx, 2);
    if (i === 8) {
      v.selectorSearch = InputState.new({
        value: "",
        placeholder: "Find a worker…",
      });
      s.menu = "worker-selector";
    } else if (i === 9) s.menu = "factory-actions";
    else {
      const e = v.factoryEdit.visual;
      e.form.workers.push({ name: "patcher", role: "implement" });
      e.pane = "delete";
      e.replacement = "patcher";
      e.confirmDelete = i === 11;
    }
  }
  cx.notify();
}
