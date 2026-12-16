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
    page: "Inbox",
    selected: null,
    revision: null,
    confirmed: false,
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
  if (before && before.projectId !== value.projectId) {
    state.confirmed = false;
    state.notice = "Checkout changed. Confirm this project again.";
  }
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
