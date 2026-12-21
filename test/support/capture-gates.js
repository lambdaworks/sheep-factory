// Use the native controller and synthetic evidence in the isolated Desktop home.
import { frame as factory } from "./capture-factory.js";
import { frame as work } from "./capture-work.js";
import { frame as automation } from "./capture-automations.js";
import { frame as event } from "./capture-events.js";
import { gateFields } from "./views/gates.js";
import { control } from "./views/visual-editor.js";
import { showPane } from "./views/workflow.js";
import { prepareAutomation } from "./views/automations.js";
export const prefix = "G",
  count = 15;
const names = ["Approach", "Data migration", "Regression case"];
const gates = [
  {
    prompt: "Which approach should we take?",
    outputs: "Choose Investigate or Implement.",
    choices: ["Investigate", "Implement"],
  },
  {
    prompt: "How should existing reminders change?",
    outputs: "A migration plan.",
    when: "The storage format changes.",
  },
  {
    prompt: "Which regression case must pass?",
    outputs: "Describe the action and expected result.",
  },
];
const accepted = {
  state: "accepted",
  runId: "fix-retries",
  title: "Prevent duplicate reminders",
};
export function frame(v, cx, n) {
  const s = v.state;
  if (n <= 3) {
    factory(v, cx, 1);
    const e = v.factoryEdit.visual;
    showPane(
      v,
      cx,
      null,
      e.form.stages.findIndex((st) => st.name === "plan"),
    );
    const stage = e.form.stages[e.index];
    stage.gateOrder = names;
    stage.gates = Object.fromEntries(names.map((name, i) => [name, gates[i]]));
    if (n === 2)
      e.preview = {
        kind: "gates",
        stage: "plan",
        rows: names.map((name, i) => gateFields(v, control, name, gates[i])),
      };
    if (n === 3)
      e.preview = {
        kind: "routes",
        stage: "plan",
        rows: stage.to.map((edge, i) => ({
          stage: edge.stage,
          when: control(v, 'Gate "Approach" = "' + gates[0].choices[i] + '"'),
        })),
      };
    return;
  }
  s.editing = false;
  v.factoryEdit = null;
  v.draft = null;
  if (n >= 13) {
    if (n === 15) {
      event(v, cx, 4);
      s.data.runs = [accepted];
      const spec = s.data.eventRows[0].spec;
      Object.assign(spec, {
        target: { stage: "summarize" },
        automation: "release-notes",
        label: "Release notes",
        trigger: { event: "release.ready" },
        task: {
          task: "Summarize the change.",
          acceptance: "List the checks.",
          seconds: 120,
        },
      });
      s.eventPage.sourceRun = accepted.runId;
    } else {
      automation(v, cx, 4);
      const d = v.factoryEdit;
      const item = d.files.find((f) => f.path === d.automation.path);
      item.current = item.current.replace(
        "enabled: true",
        n === 13
          ? "enabled: true\nstage: summarize"
          : "enabled: true\nworker: analyst\nmodel: gpt-5",
      );
      if (n === 14)
        d.automation.panel = { kind: "Switch to stage", stage: "summarize" };
      prepareAutomation(v);
    }
    return;
  }
  work(v, cx, n === 4 ? 1 : n >= 10 ? 2 : n === 9 ? 5 : 4);
  const d = s.data,
    r = d.detail;
  if (n >= 10) {
    d.graph.entryOptions = d.draft.form.entryOptions;
    d.runs = [accepted];
    const f = v.draft;
    f.task.set_value("Prepare release notes");
    f.acceptance.set_value("List the change and the checks that passed.");
    f.target = n === 10 ? { worker: "analyst" } : { stage: "summarize" };
    if (n === 12) {
      f.target.sourceRun = accepted.runId;
      s.preview = {
        entry: {
          worker: "foreman",
          stage: "summarize",
          sourceRun: accepted.runId,
          digest: "b82e610fa572",
        },
        input: {
          task: { task: f.task.value(), acceptance: f.acceptance.value() },
          revision: d.activeRevision,
        },
      };
    }
    return;
  }
  Object.assign(d.runs[0], {
    state: "await_gate",
    gateStage: "plan",
    question: "Approach",
  });
  if (n === 4) {
    d.runs = d.runs.filter((item) => item.state !== "running");
    return;
  }
  const history = names.map((name, index) => ({
    ...gates[index],
    name,
    index,
    total: 3,
    stage: "plan",
    attempt: 1,
    actor: "You",
    at: d.refreshed,
    revision: r.revision,
    evidenceDigest: "ac3fb186f0a2",
    visit: 1,
    gateId: "decision-" + index,
  }));
  history[0].answer = "Investigate";
  history[1].reason = "The storage format stays the same.";
  const answer =
    "Retry the request after reconnecting. Only one reminder should appear.";
  history[2].answer = answer;
  r.reports = [
    {
      name: "plan",
      summary:
        "Sending the same request twice creates two reminders. The test fails on the second delivery.",
    },
  ];
  if (n === 7 || n === 9) {
    r.answers = history;
    if (n === 7) {
      r.routeLog = [
        {
          from: "plan",
          to: "diagnose",
          attempt: 1,
          at: d.refreshed,
          matches: [true, false],
          conditions: [
            { stage: "diagnose", when: 'Gate "Approach" = "Investigate"' },
            { stage: "implement", when: 'Gate "Approach" = "Implement"' },
          ],
          reason: "Compared the recorded gate answers.",
        },
      ];
      r.visits = [
        {
          name: "plan",
          worker: "foreman",
          mode: "inline",
          attempt: 1,
          at: d.refreshed,
          session: "demo",
        },
      ];
      v.run.tab = "timeline";
    }
    return;
  }
  const index = n === 6 ? 2 : 0;
  r.pendingGate = history[index];
  r.answers = history.slice(0, index);
  r.state = "await_gate";
  r.stage = "analysis";
  v.updateRun(r);
  if (n === 8) v.run.stale = "Investigate";
  else v.reason.set_value(index ? answer : "Investigate");
  cx.notify();
}
