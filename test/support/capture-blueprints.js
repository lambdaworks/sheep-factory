// Private native snapshots of the twelve Phase 42 panels. Reuse the normal
// editor and review fixtures so these exercises cannot launch a delivery.
import { frame as factory } from "./capture-factory.js";
import { frame as work } from "./capture-work.js";
import { control } from "./views/visual-editor.js";
import { showPane } from "./views/workflow.js";
import { checkFile } from "./check.js";
import { completeSource } from "./views/source-scope.js";
export const prefix = "P",
  count = 12;
export function frame(v, cx, n) {
  const s = v.state;
  if (n <= 5) {
    factory(v, cx, n === 4 ? 20 : 1);
    const d = v.factoryEdit;
    if (n === 4) {
      const file = d.file;
      const broken = file.editor
        .value()
        .replace("stage: diagnose", "stage: missing")
        .replace(
          "worker: analyst\n          prompt: Trace",
          "worker: foreman\n          prompt: Trace",
        )
        .replace(
          "to: end\n      to: implement",
          "to: trace\n      to: implement",
        );
      file.editor.set_value(broken);
      file.issues = checkFile(file.path, completeSource(file));
      return;
    }
    const e = d.visual;
    const item = n === 3 ? "diagnose" : n === 5 ? "summarize" : "plan";
    showPane(
      v,
      cx,
      null,
      e.form.stages.findIndex((stage) => stage.name === item),
    );
    if (n === 2)
      e.preview = {
        kind: "routes",
        stage: item,
        rows: e.form.stages[e.index].to.map((edge) => ({
          stage: edge.stage,
          when: control(v, edge.when),
        })),
      };
    return;
  }
  s.editing = false;
  v.factoryEdit = null;
  work(v, cx, n === 6 ? 2 : n === 10 ? 12 : n === 11 ? 7 : 11);
  const d = s.data,
    r = d.detail;
  if (n === 6) {
    v.draft.adapter = "codex";
    d.sessionSupport = false;
    d.runs = [];
    d.graph.stages = d.draft.form.stages.map((stage) => ({
      ...stage,
      model: "gpt-5",
      reasoning: "medium",
    }));
    s.catalog = null;
    return;
  }
  v.draft = null;
  const at = "2026-12-21T09:35:12.000Z";
  r.routeLog = [
    {
      from: "plan",
      to: "diagnose",
      matches: [true, true],
      conditions: d.draft.form.stages.find((item) => item.name === "plan").to,
      reason: "Replaying request 1842 produces two reminders.",
      attempt: 1,
      at,
    },
  ];
  r.visits = [
    "scope",
    "plan",
    "trace",
    "isolate",
    "diagnose",
    "implement",
    "review",
  ].map((name, j) => {
    const stage = d.draft.form.stages.find((item) => item.name === name);
    return {
      ...stage,
      session: j < 2 ? "f31c…904b" : j < 5 ? "aa20…7c13" : "c82b…71a" + j,
      at,
      attempt: 1,
      ...(name === "diagnose"
        ? { summary: "The retry path appends before checking the request ID." }
        : {}),
    };
  });
  r.visits.splice(2, 0, {
    ...r.visits[1],
    mode: "route",
    name: "plan · route",
  });
  if (n === 8) v.run.trace = 0;
  if (n === 9) v.run.trace = "sessions";
  if (n === 10)
    Object.assign(r, {
      stage: "analysis",
      analysisName: "trace",
      cursor: "trace",
      visits: r.visits.slice(0, 3),
      reason: "The coordinator stopped after saving the route.",
    });
  if (n === 11)
    Object.assign(r, {
      attempt: 2,
      reports: [
        {
          name: "Diagnose",
          summary: "A replay created a duplicate reminder.",
          beforeBuild: true,
        },
      ],
    });
  if (n === 12)
    Object.assign(r, { state: "exhausted", attempt: 3, canAccept: false });
  cx.notify();
}
