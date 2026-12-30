import { spaceFolder } from "./space-model.js";

export function context(spaces, focus, panes) {
  const space = spaces.find((s) => s.active);
  const tab = space?.tabs.find((t) => t.active);
  const cwd = spaceFolder(space, focus, panes);
  return {
    key: JSON.stringify([space?.id, space?.machine, tab?.id, cwd]),
    cwd,
    remote: !!space?.machine,
  };
}
export function projectHint(remote) {
  return remote
    ? [
        "This space is on another computer",
        "The panel works only with projects on the computer it is installed on. Open it in Herdr on that computer, or choose a local space.",
      ]
    : [
        "Open a project",
        "Choose a local Herdr space with a Git checkout and at least one commit.",
      ];
}
const priority = ["inspection", "await_gate", "await_owner", "exhausted"];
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
  return !["reported", "failed", "accepted", "discarded", "canceled"].includes(
    run.state,
  );
}
const mcpSetup = (state) => !["ready", "unchecked"].includes(state);

export function mcpNotices(d) {
  const out = [];
  for (const m of d?.mcpServers ?? [])
    if (mcpSetup(m.state))
      out.push({ server: m.name, machine: "This Mac", state: m.state });
  for (const r of d?.remoteRunners ?? [])
    for (const m of r.snapshot?.runner?.mcp ?? [])
      if (mcpSetup(m.state))
        out.push({ server: m.name, machine: r.name, state: m.state });
  return out;
}

export function overview({ runs, changes, mcpServers, remoteRunners }) {
  const decisions = inbox(runs);
  const setup = mcpNotices({ mcpServers, remoteRunners });
  const running = runs.filter((r) => active(r) && !priority.includes(r.state));
  const recent = runs.filter((r) => !active(r) && !r.dismissed).slice(0, 3);
  return {
    decisions,
    running,
    recent,
    changes: changes ?? [],
    setup,
    count:
      changes == null ? null : decisions.length + changes.length + setup.length,
  };
}

export function canGoBack(s) {
  return !!(
    s.picker ||
    s.remoteDetail ||
    s.eventPage ||
    s.editing ||
    s.factoryReview ||
    s.previous ||
    (["Blueprint", "Revisions"].includes(s.page) && (s.source || s.revision)) ||
    (s.page === "Setup" && s.setup) ||
    s.selected ||
    s.review ||
    s.proposal ||
    s.benchmark ||
    s.investigation ||
    s.metric ||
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
export function viewerTab(runId, terminals, panes) {
  const addresses = new Set(
    terminals
      .filter((t) => t.labels?.["factory.viewer"] === runId)
      .map((t) => t.address),
  );
  return (
    panes.find((p) => p.terminal && addresses.has(p.terminal))?.tab ?? null
  );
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
export function ordinal(n) {
  const tens = n % 100,
    ones = n % 10;
  const suffix =
    tens >= 11 && tens <= 13
      ? "th"
      : ones === 1
        ? "st"
        : ones === 2
          ? "nd"
          : ones === 3
            ? "rd"
            : "th";
  return n + suffix;
}
export function queueLine(position) {
  return position ? ordinal(position) + " in line" : "In line";
}
export function parallelNote(parallel) {
  const p = parallel?.project,
    m = parallel?.machine;
  if (!p || !m) return "";
  const limit = p.unlimited ? m : m.unlimited ? p : p.limit <= m.limit ? p : m;
  return limit.unlimited
    ? ""
    : limit.used + " of " + limit.limit + " parallel runs are working.";
}
export function label(value) {
  return (
    {
      reported: "Report ready",
      await_gate: "Needs answer",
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
    polling: false,
    notice: "",
    data: null,
    epoch: 0,
  };
}
export function readFailed(state, message) {
  state.online = false;
  state.error = message || "Factory bridge unavailable.";
  if (state.data?.detail?.cached)
    state.data.detail = { ...state.data.detail, cached: false };
}
export function applySnapshot(state, value) {
  const before = state.data;
  if (value.interruptedSave)
    state.notice =
      "Recovered an interrupted save. The active revision stayed the same. Review the files again.";
  if (
    before?.detail?.gate &&
    !before.detail.cached &&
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
    state.stageIndex = buildStage(value.graph);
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

export function intakeAction(draft, state) {
  if (
    !draft.daily &&
    draft.target &&
    draft.runner === undefined &&
    !state.preview
  )
    return state.checkingInput ? "Checking…" : "Review start";
  if (!draft.daily) return state.pending ? "Starting…" : "Start run";
  if (state.checkingInput) return "Checking…";
  if (state.preview) return state.pending ? "Saving…" : "Save paused schedule";
  return "Review schedule →";
}

export function startRunners(data) {
  return (data.remoteRunners ?? []).filter((runner) =>
    runner.snapshot.capabilities.includes("start"),
  );
}

export function platformName(profile) {
  const os = profile.os ?? profile.platform;
  const system =
    { macos: "macOS", darwin: "macOS", linux: "Linux", windows: "Windows" }[
      os
    ] ?? os;
  const arch =
    profile.arch === "aarch64"
      ? "ARM64"
      : profile.arch === "x86_64"
        ? "x86-64"
        : profile.arch;
  return [system, profile.version, arch].filter(Boolean).join(" · ");
}

export function machineStatus(data, entry, adapter) {
  const { snapshot: s } = entry,
    r = s.runner,
    checks = data.graph?.compatibility ?? [];
  let issue;
  if (!data.activeRevision || !data.graph?.ready)
    issue = "Review the active factory.";
  else if (!s.capabilities.includes("start")) issue = "Read-only access.";
  else if (s.stale || !r) issue = "Refresh the machine snapshot.";
  else if (entry.checkout && entry.checkout !== r.path)
    issue = "Linked checkout changed.";
  else if (s.revision !== data.activeRevision)
    issue = "Factory revision differs.";
  else if (s.base !== data.base) issue = "Base commit differs.";
  else if (checks.length && r.policy?.length !== checks.length)
    issue = "Machine has not verified this policy.";
  else {
    const index = checks.findIndex((_, i) => r.policy[i] !== null);
    if (index >= 0) {
      const check = checks[index],
        required = data.graph.execution?.runners?.find(
          (p) => p.name === check.runner,
        );
      issue = check.worker + " · " + r.policy[index];
      if (required)
        issue +=
          "  Requires " +
          platformName(required) +
          ". " +
          entry.name +
          " has " +
          platformName(r) +
          ".";
    } else if (adapter ? !r.adapters?.includes(adapter) : !r.adapters?.length)
      issue = (adapter ?? "Worker") + " unavailable.";
    else {
      const server = (r.mcp ?? []).find(
        (m) => !["ready", "unchecked"].includes(m.state),
      );
      if (server)
        issue =
          "MCP server " +
          server.name +
          " · " +
          server.label +
          " on " +
          entry.name +
          ".";
    }
  }
  const busy = r?.busy || (!r?.unlimited && r?.used >= r?.limit);
  return {
    issue,
    busy,
    label: issue ? "Incompatible" : busy ? "Busy" : "Ready",
  };
}

export function placement(data, draft) {
  const runners = startRunners(data).map((entry) => ({
    ...entry,
    ...machineStatus(data, entry, draft.adapter),
  }));
  const available = runners
    .filter((r) => !r.issue)
    .sort(
      (a, b) =>
        Number(a.busy) - Number(b.busy) ||
        a.snapshot.runner.used - b.snapshot.runner.used,
    );
  const choice = draft.daily ? undefined : draft.runner;
  let issue, hook;
  if (choice === undefined) {
    const target = !draft.daily && draft.target;
    const worker =
      target &&
      (target.worker ??
        data.graph?.stages?.find((stage) => stage.name === target.stage)
          ?.worker);
    const blocked = (
      worker ? data.graph?.workerChecks : data.graph?.compatibility
    )?.find((row) => (!worker || row.worker === worker) && row.reason);
    if (blocked) {
      hook = !!blocked.hookPath;
      issue = (hook ? "" : blocked.worker + " · ") + blocked.reason;
    }
  } else if (choice === null) {
    if (!available.length) issue = "No linked machine can run every worker.";
  } else issue = runners.find((r) => r.name === choice)?.issue;
  return { runners, match: available[0], issue, hook };
}

export function executionRunner(choice, runners) {
  if (choice === null) return runners.length ? null : undefined;
  return runners.some(({ name }) => name === choice) ? choice : undefined;
}

export function launchInput(draft, data) {
  const value = (key) => draft[key].value().trim();
  return {
    runId: draft.runId,
    ...(!draft.daily && draft.runner === undefined && draft.target
      ? { target: draft.target }
      : {}),
    expectedVersion: 0,
    revision: data.activeRevision,
    generation: data.generation,
    base: data.base,
    adapter: draft.adapter,
    taskType: value("type"),
    task: {
      task: value("task"),
      acceptance: value("acceptance"),
      seconds: Number(value("seconds")),
      ...(value("bugId") ? { bugId: value("bugId") } : {}),
    },
    daily: draft.daily
      ? { key: value("scheduleName"), time: value("time"), zone: value("zone") }
      : null,
  };
}

const validId = (value) => /^[a-zA-Z0-9_-]{1,64}$/.test(value);
export function draftIssue({ task, taskType, daily, target }) {
  if (target?.stage && !target.sourceRun)
    return "Select an accepted source run.";
  if (!task.task) return "Describe what should change.";
  if (!task.acceptance) return "Describe how to verify the change.";
  if (!taskType || taskType.length > 64)
    return "Use a task type of 1–64 characters in Advanced settings.";
  if (task.bugId && !validId(task.bugId))
    return "Use 1–64 letters, digits, dashes or underscores for the bug ID.";
  if (
    !Number.isInteger(task.seconds) ||
    task.seconds < 1 ||
    task.seconds > 1800
  )
    return "Use 1–1800 whole seconds per stage in Advanced settings.";
  if (daily && !validId(daily.key))
    return "Use 1–64 letters, digits, dashes or underscores for the schedule ID.";
  if (daily && (!/^([01]\d|2[0-3]):[0-5]\d$/.test(daily.time) || !daily.zone))
    return "Enter a daily time in HH:MM and a time zone.";
  return "";
}

export function invalidAttempts(input) {
  const attempts = Number(input.value());
  return !Number.isSafeInteger(attempts) || attempts < 1;
}

export function starterIssues(f) {
  const issues = {};
  const name = f.name.value().trim();
  if (!name || name.length > 120 || /[\x00-\x1f]/.test(name))
    issues.name = "Enter a factory name of up to 120 characters.";
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,119}$/.test(f.model.value().trim()))
    issues.model = "Enter a Codex model ID such as gpt-6.2-sol.";
  if (invalidAttempts(f.attempts))
    issues.attempts = "Use a positive whole number of attempts.";
  const threshold = Number(f.threshold.value());
  if (!f.threshold.value().trim() || !(threshold >= 0 && threshold <= 10))
    issues.threshold = "Use a shadow threshold from 0 to 10.";
  return issues;
}

export function starterIssue(f) {
  return Object.values(starterIssues(f))[0] ?? "";
}

export function buildStage(graph) {
  const stages = graph?.stages ?? [];
  const target = stages.at(-1)?.to?.[0]?.stage;
  return Math.max(
    0,
    stages.findIndex(
      (stage) => stage.kind === "build" || (!!target && stage.name === target),
    ),
  );
}

export function stageTitle(stages, i) {
  const name = stages[i]?.name;
  if (name) {
    if (name === "implement" && buildStage({ stages }) === i) return "Build";
    return name[0].toUpperCase() + name.slice(1);
  }
  return i === 0 ? "Scope" : i === stages.length - 1 ? "Review" : "Build";
}

export function buildTitle(form) {
  return stageTitle(form.stages, buildStage(form));
}

export function workflowSections(form) {
  const count = form.stages.length;
  return [
    [count + 1, "Defaults", "Model, attempts & skills"],
    ...form.stages.map((stage, i) => [
      i,
      stageTitle(form.stages, i),
      stage.worker,
    ]),
    [
      count,
      "Owner & scoring",
      form.scorer ? "Approval, threshold & rubric" : "Approval & threshold",
    ],
  ];
}

export function fileGroups(paths) {
  const groups = new Map(
    [
      "",
      "Stage prompts",
      "Worker instructions",
      "Shared skills",
      "Scoring rubrics",
      "Other files",
    ].map((name) => [name, []]),
  );
  paths.forEach((path, index) => {
    if (!path) return;
    const [folder, name, part, skill, file] = path.split("/");
    let group = "Other files",
      title = path,
      nested = false;
    if (path === "factory.yaml") group = "";
    else if (folder === "stages") {
      group = "Stage prompts";
      title = path.slice(folder.length + 1);
    } else if (
      folder === "workers" &&
      (part === "worker.md" || (part === "skills" && file === "SKILL.md"))
    ) {
      group = "Worker instructions";
      nested = part === "skills";
      title = nested ? "↳ " + skill : name;
    } else if (folder === "skills" && part === "SKILL.md") {
      group = "Shared skills";
      title = name;
    } else if (folder === "scorers" && part === "scorer.md") {
      group = "Scoring rubrics";
      title = name;
    }
    groups.get(group).push({ index, path, title, nested, worker: name });
  });
  groups
    .get("Worker instructions")
    .sort(
      (a, b) =>
        a.worker.localeCompare(b.worker) ||
        Number(a.nested) - Number(b.nested) ||
        a.title.localeCompare(b.title),
    );
  return [...groups].filter(([, files]) => files.length);
}

export function folderAccess(error, paths) {
  if (!/took longer than/.test(String(error?.message ?? error))) return;
  const folder = paths
    .map((path) =>
      /^\/Users\/[^/]+\/(Desktop|Documents|Downloads)\//.exec(path + "/"),
    )
    .find(Boolean)?.[1];
  if (folder)
    return Error(
      `Sheep Factory took too long to respond. macOS may be blocking Herdr from your ${folder} folder. Select Allow if macOS asks, or turn on ${folder} Folder for Herdr in System Settings → Privacy & Security → Files and Folders.`,
    );
}
