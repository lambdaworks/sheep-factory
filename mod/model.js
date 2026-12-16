export function context(spaces, focus, panes) {
  const space = spaces.find((s) => s.active);
  const tab = space?.tabs.find((t) => t.active);
  const local = space && !space.machine;
  const focused =
    tab && focus?.space === space.id && focus.tab === tab.id ? focus.cwd : null;
  const folder =
    local &&
    (focused ||
      panes.find((p) => tab && p.tab === tab.id && p.focused)?.cwd ||
      space.folder);
  const cwd = folder?.startsWith?.("/") ? folder : "";
  return {
    key: JSON.stringify([space?.id, space?.machine, tab?.id, cwd]),
    cwd,
    remote: !!space?.machine,
  };
}
const priority = ["inspection", "await_owner", "exhausted"];
export function inbox(runs) {
  return runs
    .filter((r) => priority.includes(r.state))
    .sort(
      (a, b) =>
        priority.indexOf(a.state) - priority.indexOf(b.state) ||
        a.updated.localeCompare(b.updated),
    );
}
export function active(run) {
  return !["failed", "accepted", "discarded", "canceled"].includes(run.state);
}
export function overview({ runs, changes }) {
  const decisions = inbox(runs);
  const running = runs.filter((r) => active(r) && !priority.includes(r.state));
  const recent = runs.filter((r) => !active(r)).slice(0, 3);
  return {
    decisions,
    running,
    recent,
    changes: changes ?? [],
    count: changes == null ? null : decisions.length + changes.length,
  };
}

export function canGoBack(s) {
  return !!(
    s.picker ||
    s.editing ||
    s.factoryReview ||
    s.previous ||
    (["Blueprint", "Revisions"].includes(s.page) && (s.source || s.revision)) ||
    (s.page === "Setup" && s.setup) ||
    s.selected ||
    s.review ||
    s.proposal ||
    s.benchmark ||
    s.qualityOrigin ||
    s.page === "Projects" ||
    s.page === "New run"
  );
}

export function currentChange(data, target) {
  return (
    data.changes?.some(
      (change) =>
        change.kind === target.kind &&
        change.id === target.id &&
        change.comparison === target.comparison,
    ) ?? false
  );
}

export function elapsed(run, now) {
  const seconds = Math.max(
    0,
    Math.floor(
      (Date.parse(active(run) ? now : run.updated) - Date.parse(run.started)) /
        1000,
    ),
  );
  return seconds < 60
    ? seconds + "s"
    : Math.floor(seconds / 60) + "m " + (seconds % 60) + "s";
}
export function terminalFor(event, terminals) {
  return (
    typeof event.executionId === "string" &&
    event.executionId.length > 0 &&
    /^t[a-z0-9]+$/.test(event.terminal || "") &&
    terminals.some(
      (t) =>
        t.address === event.terminal &&
        t.labels?.["factory.execution"] === event.executionId,
    )
  );
}
export function newId() {
  return (
    "hf-" +
    Date.now().toString(36) +
    "-" +
    Math.random().toString(36).slice(2, 12)
  );
}
export function label(value) {
  return (
    {
      await_owner: "Needs review",
      inspection: "Needs inspection",
      exhausted: "Attempt limit",
      canceling: "Stopping",
      accepted: "Accepted locally",
    }[value] || value.replace(/_/g, " ").replace(/^./, (s) => s.toUpperCase())
  );
}
export function initial() {
  return {
    page: "Work",
    review: null,
    selected: null,
    revision: null,
    online: false,
    pending: false,
    loading: false,
    notice: "",
    data: null,
    epoch: 0,
  };
}
export function applySnapshot(state, value) {
  const before = state.data;
  if (
    before?.detail?.gate &&
    value.detail?.runId === before.detail.runId &&
    before.detail.version !== value.detail.version &&
    !state.pending
  ) {
    state.notice =
      "This review changed to " +
      label(value.detail.state) +
      ". Inspect the current evidence before deciding.";
  }
  if (
    ["Blueprint", "Revisions"].includes(state.page) &&
    before?.graph?.revision !== value.graph?.revision
  ) {
    state.source = null;
    state.stageIndex = 0;
  }
  state.data = value;
  state.online = true;
}
export function decision(run, disposition, reason) {
  return {
    command: "decide",
    runId: run.runId,
    expectedVersion: run.version,
    ...run.gate,
    disposition,
    reason,
  };
}
export function chunkLines(text, length = 110) {
  const chunks = [];
  for (const line of text.split("\n")) {
    if (line.length <= length) chunks.push(line);
    else
      for (let i = 0; i < line.length; i += length)
        chunks.push(line.slice(i, i + length));
  }
  return chunks;
}

export const fileList = (value) =>
  value
    .split(/[,\r\n]/)
    .map((file) => file.trim())
    .filter(Boolean);
export const isTest = (file) => /\.test\.[cm]?js$/.test(file);

export function suggestedTest(paths) {
  const source = paths.find((file) => !isTest(file) && /\.[cm]?js$/.test(file));
  return source
    ? source.replace(/(\.[cm]?js)$/, ".test$1")
    : "regression.test.mjs";
}

export function pickedPaths(root, paths) {
  return paths.map((path) => {
    if (!path.startsWith(root + "/"))
      throw Error("Choose files inside " + root + ".");
    const local = path.slice(root.length + 1);
    if (/[,\n\r]/.test(local) || local.trim() !== local)
      throw Error(
        "Choose files without commas, line breaks or surrounding spaces.",
      );
    return local;
  });
}

export function automatic(draft) {
  return draft.adapter === "codex" && !draft.restricted;
}

export function launchInput(draft, data) {
  const demo = draft.adapter === "demo";
  const value = (key) => draft[key].value().trim();
  return {
    runId: draft.runId,
    expectedVersion: 0,
    revision: data.activeRevision,
    generation: data.generation,
    base: data.base,
    adapter: draft.adapter,
    taskType: demo ? "Bug fix" : value("type"),
    task: demo
      ? data.demo
      : {
          task: value("task"),
          acceptance: value("acceptance"),
          files: automatic(draft) ? [] : fileList(value("files")),
          seconds: Number(value("seconds")),
          ...(value("bugId") ? { bugId: value("bugId") } : {}),
        },
    daily: draft.daily
      ? { key: value("scheduleName"), time: value("time"), zone: value("zone") }
      : null,
  };
}

const validId = (value) => /^[a-zA-Z0-9_-]{1,64}$/.test(value);
export function draftIssue({ task, taskType, daily }, suggest = false) {
  if (!task) return "The demo requires the original reminders checkout.";
  if (!task.task) return "Describe what should change.";
  if (!task.acceptance) return "Describe how to verify the change.";
  if (!suggest && !task.files.length)
    return "Choose files in Advanced settings.";
  if (task.files.length > 24)
    return "Choose up to 24 files, including a new regression test.";
  if (!suggest && !task.files.some(isTest))
    return "Add a new .test.js, .test.mjs or .test.cjs file.";
  if (!taskType || taskType.length > 64)
    return "Use a task type of 1–64 characters in Advanced settings.";
  if (task.bugId && !validId(task.bugId))
    return "Use 1–64 letters, digits, dashes or underscores for the bug ID.";
  if (!Number.isInteger(task.seconds) || task.seconds < 1 || task.seconds > 300)
    return "Use 1–300 whole seconds per stage in Advanced settings.";
  if (daily && !validId(daily.key))
    return "Use 1–64 letters, digits, dashes or underscores for the schedule ID.";
  if (daily && (!/^([01]\d|2[0-3]):[0-5]\d$/.test(daily.time) || !daily.zone))
    return "Enter a daily time in HH:MM and a time zone.";
  return "";
}

export function starterIssue(f) {
  const name = f.name.value().trim();
  if (!name || name.length > 120 || /[\x00-\x1f]/.test(name))
    return "Enter a factory name of up to 120 characters.";
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,119}$/.test(f.model.value().trim()))
    return "Enter a Codex model ID such as gpt-5.";
  const attempts = Number(f.attempts.value());
  if (!Number.isSafeInteger(attempts) || attempts < 1)
    return "Use a positive whole number of attempts.";
  const threshold = Number(f.threshold.value());
  if (!f.threshold.value().trim() || !(threshold >= 0 && threshold <= 10))
    return "Use a shadow threshold from 0 to 10.";
  return "";
}
