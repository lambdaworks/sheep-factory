// Use the native controller and synthetic evidence in the isolated Desktop home.
import { frame as factory } from "./capture-factory.js";
import { frame as work } from "./capture-work.js";
import { frame as automation } from "./capture-automations.js";
import { frame as event } from "./capture-events.js";
import { gateFields } from "./views/gates.js";
import { control } from "./views/visual-editor.js";
import { runView } from "./views/run-model.js";
import { previewKey } from "./views/artifacts.js";
import previews from "./capture-previews.js";
import { showPane } from "./views/workflow.js";
import { prepareAutomation } from "./views/automations.js";
export const prefix = "G",
  count = 24;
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
const artifacts = [
  {
    id: "plan:0",
    name: "Retry flow",
    type: "mermaid",
    description: "How a retried request is handled",
    stage: "plan",
    attempt: 1,
  },
  {
    id: "build:0",
    name: "Reminder card",
    type: "svg",
    description: "The confirmation a person sees",
    stage: "implement",
    attempt: 1,
  },
  {
    id: "plan:1",
    name: "Rollout",
    type: "mermaid",
    description: "Order of the two releases",
    stage: "plan",
    attempt: 1,
  },
];
function artifactFrame(v, cx, n) {
  const review = n === 21 || n === 22;
  work(v, cx, review ? 5 : 4);
  const d = v.state.data,
    r = d.detail;
  const items = review ? artifacts.slice(0, 2) : [artifacts[n === 23 ? 2 : 0]];
  r.artifacts = items.map((item) => ({ ...item, asked: !review }));
  if (!review) {
    r.pendingGate = {
      name: "Plan",
      stage: "plan",
      attempt: 1,
      total: 1,
      index: 0,
      visit: 1,
      revision: r.revision,
      evidenceDigest: "ac3fb186f0a2",
      gateId: "artifact-" + n,
      prompt:
        n === 23
          ? "Is this rollout order right?"
          : "Does this flow fix the duplicate?",
      outputs:
        n === 23
          ? "Reply “go”, or give the order you want."
          : "Reply “go”, or say what the flow is missing.",
    };
    r.state = "await_gate";
    r.stage = "analysis";
    Object.assign(d.runs[0], {
      state: "await_gate",
      gateStage: "plan",
      question: "Plan",
    });
    r.gateEvidence =
      n === 23
        ? "Release the ID check first, then clean up the existing duplicates."
        : "Check the request ID before saving. A retry returns the reminder that already exists.";
    r.visits = [
      { name: "plan", worker: "foreman", mode: "inline", attempt: 1 },
    ];
  }
  for (const item of items)
    v.previews.set(previewKey(r, item), previews[artifacts.indexOf(item)]);
  v.run = runView(r);
  v.reason.set_value("");
  if (review) v.run.tab = "artifacts";
  if (n === 20) v.run.artifact = "plan:0";
  if (n === 22) {
    v.run.artifact = "build:0";
    v.run.artifactSource = true;
  }
  cx.notify();
}
export function frame(v, cx, n) {
  const s = v.state;
  if (n === 24) {
    factory(v, cx, 1);
    const e = v.factoryEdit.visual;
    const find = (name) => e.form.stages.find((s) => s.name === name);
    const scope = find("scope"),
      brief = find("plan"),
      preview = find("diagnose"),
      draft = find("implement"),
      review = find("review");
    scope.to = "brief";
    for (const [stage, name] of [
      [preview, "strategist"],
      [draft, "writer"],
      [review, "editor"],
    ]) {
      e.form.workers.find((w) => w.name === stage.worker).name = name;
      stage.worker = name;
    }
    Object.assign(brief, {
      name: "brief",
      worker: preview.worker,
      mode: "child",
      to: "preview",
      gateOrder: ["direction"],
      gates: { direction: { prompt: "Is the brief ready?" } },
    });
    Object.assign(preview, {
      name: "preview",
      start: undefined,
      gateOrder: ["next"],
      gates: {
        next: {
          prompt: "Another preview or draft?",
          outputs: "Choose Revise preview or Draft.",
        },
      },
      to: [
        { stage: "preview", when: 'Gate "next" = "Revise preview"' },
        { stage: "draft", when: 'Gate "next" = "Draft"' },
      ],
    });
    e.inputs["2.prompt"].set_value(
      "Show the proposed copy and design options. Apply the latest feedback before asking for a selection.",
    );
    e.inputs["2.inputs"].set_value("Brief and owner feedback.");
    e.inputs["2.outputs"].set_value("Copy, previews and a recommendation.");
    draft.name = "draft";
    review.to[0].stage = "draft";
    e.form.stages = [scope, brief, preview, draft, review];
    showPane(v, cx, null, 2);
    return;
  }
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
  if (n >= 13 && n <= 15) {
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
  if (n >= 19) return artifactFrame(v, cx, n);
  work(v, cx, n === 4 ? 1 : n >= 10 && n <= 12 ? 2 : n === 9 ? 5 : 4);
  const d = s.data,
    r = d.detail;
  if (n >= 10 && n <= 12) {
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
  if (n >= 16) {
    Object.assign(r.pendingGate, {
      stage: "brief",
      total: 1,
      choices: undefined,
      prompt: "Read the brief. Is the angle right, and what is missing?",
      outputs:
        'Reply "go", or give the motivation, corrections, visual direction or fun fact the writer should use.',
    });
    const parts = [
      "**Format** — Culture. One holiday greeting for `@_lambdaworks`.",
      "**Angle** — Wish the reader happy holidays in the team’s own voice.",
      "**Open questions**\n\n- Which team photo should the card use?\n- Which platform comes first?",
    ];
    if (n === 17)
      parts.push(
        "## Layout\n\n| Area | Content |\n| --- | --- |\n| Top | Photo |\n| Bottom | Greeting |",
        "```mermaid\nflowchart LR\n  Brief --> Draft --> Review\n```",
        ...Array.from(
          { length: 6 },
          (_, i) =>
            "**Fact " +
            (i + 1) +
            "** — The team greeting is the only claim. See `marketing/social-media/post-types.md`.",
        ),
      );
    if (n === 18)
      parts.push("![Remote](https://example.invalid/a.png) <b>tag</b>");
    r.gateEvidence = parts.join("\n\n");
    r.visits = [
      { name: "brief", worker: "strategist", mode: "child", attempt: 1 },
    ];
    v.run = runView(r);
    v.reason.set_value(
      n === 17
        ? "Go. No photo this time, so I approve an exception to the photo rule. Describe a text-only card that uses the brand shapes. Keep the caption to the greeting."
        : "",
    );
  } else if (n === 8) v.run.stale = "Investigate";
  else {
    if (!index) v.run.choice = "Investigate";
    v.reason.set_value(index ? answer : "Please check the reconnect case.");
  }
  cx.notify();
}
