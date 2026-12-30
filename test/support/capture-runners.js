import { frame as factory } from "./capture-factory.js";
import { frame as work } from "./capture-work.js";
import { factoryDestination } from "./views/factory-navigation.js";
import { destinationKey } from "./views/project-model.js";
export const prefix = "R",
  count = 13;
export function frame(v, cx, n) {
  const s = v.state;
  Object.assign(s, {
    harnessDialog: null,
    harnesses: {
      codex: { status: "Ready", auth: "subscription" },
      "claude-code": {
        status: [10, 12].includes(n) ? "Ready" : "Sign-in required",
        auth: "subscription",
      },
      pi: { status: "Not installed" },
      opencode: { status: "Sign-in required" },
    },
    menu: null,
    picker: null,
    editing: false,
    workerExecution: false,
    runnerSettings: false,
    scoring: false,
  });
  v.factoryEdit = null;
  v.draft = null;
  if (n >= 9) {
    work(v, cx, 2);
    const g = s.data.graph;
    g.required = ["foreman", "builder", "reviewer"];
    g.workers = {
      foreman: { type: "codex", model: "gpt-5.4" },
      builder: { type: "claude-code", model: "claude-sonnet-4-6" },
      reviewer: { type: "codex", model: "gpt-5.4" },
    };
    v.draft.task.set_value("Prevent duplicate reminders.");
    v.draft.acceptance.set_value("A retry saves one reminder.");
    if (n === 13) {
      g.required = ["foreman", "strategist", "writer", "editor"];
      g.workers = Object.fromEntries(
        g.required.map((name) => [
          name,
          { type: "codex", model: "gpt-6.3-astra", reasoningLevel: "high" },
        ]),
      );
    } else if (n > 10)
      s.harnessDialog = {
        type: "claude-code",
      };
    return;
  }
  if (n === 1 || n === 2 || n === 7) {
    factory(v, cx, 1);
    s.worker = "builder";
    s.runnerSettings = n === 1;
    s.runnerDefinition = "runners/backend.yaml";
    s.workerExecution = n === 2;
    factoryDestination(v, cx, n === 2 ? "Workers" : "Settings");
    if (n === 7) s.menu = "settings-selector";
    return;
  }
  work(v, cx, n === 6 ? 11 : n === 3 || n === 8 ? 1 : 2);
  const d = s.data;
  const execution = d.draft.form.execution;
  d.graph.execution = execution;
  d.graph.compatibility = ["foreman", "builder", "reviewer"].map((worker) => ({
    worker,
    runner: execution.workers[worker].runner,
  }));
  const destinations = ["Build server", "Travel Mac"].map((name, i) => ({
    name,
    projectId: "project" + i,
    linked: true,
    checkout: "/srv/reminders",
    snapshot: {
      machine: name,
      identity: "machine" + i,
      at: d.refreshed,
      capabilities: ["start", "status"],
      revision: d.activeRevision,
      base: d.base,
      runs: [],
      runner: {
        path: "/srv/reminders",
        platform: "darwin",
        arch: i ? "x86_64" : "aarch64",
        adapters: ["codex"],
        limit: 2,
        used: 1,
        policy: [null, i ? "CPU architecture does not match." : null, null],
      },
    },
  }));
  d.remoteRunners = destinations;
  if (n === 3 || n === 8) {
    const first = destinationKey(destinations[0]);
    s.picker = {
      machines: true,
      expanded: first,
      compatibility: n === 3 ? first : null,
      data: {
        refreshed: d.refreshed,
        directory: { used: 0, limit: 1, destinations },
      },
    };
  } else if (n === 6) {
    const r = d.detail;
    Object.assign(r, {
      state: "inspection",
      candidate: null,
      gate: null,
      review: null,
      check: null,
      reason: "Factory hook 2 · Proposed write denied.",
      stage: "build",
      policyEvents: [
        {
          order: 1,
          worker: "builder",
          attempt: 1,
          origin: "defaults",
          tool: "Write",
          path: "config/release.json",
          blocked: false,
          outcome: "allowed",
        },
        {
          order: 2,
          worker: "builder",
          attempt: 1,
          origin: "factory",
          tool: "Write",
          path: "config/release.json",
          blocked: true,
          outcome: "denied",
        },
      ],
    });
    r.events = r.events.slice(0, 2);
    r.events[1].event = "write_denied";
  } else v.draft.runner = n === 4 ? null : "Travel Mac";
}
