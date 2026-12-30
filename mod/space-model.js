export const routeKey = "sheep-factory.route";

export const visibleKey = "sheep-factory.visible";

export function spaceFolder(space, focus, panes) {
  if (!space || space.machine) return "";
  const tab = space.tabs.find((t) => t.active);
  const cwd =
    (tab && focus?.space === space.id && focus.tab === tab.id && focus.cwd) ||
    (tab && panes.find((p) => p.tab === tab.id && p.focused)?.cwd);
  if (cwd) return cwd.startsWith("/") ? cwd : "";
  if (tab) {
    const selected = panes.filter((p) => p.tab === tab.id);
    const folders = new Set(selected.map((p) => p.cwd).filter(Boolean));
    if (!folders.size && selected.some((p) => p.mod))
      for (const p of panes)
        if (p.cwd && space.tabs.some((t) => t.id === p.tab)) folders.add(p.cwd);
    if (folders.size === 1) {
      const [folder] = folders;
      return folder.startsWith("/") ? folder : "";
    }
    if (folders.size) return "";
  }
  return space.folder?.startsWith("/") ? space.folder : "";
}

export function localSpaces(list, panes, focus) {
  return list.flatMap((space) => {
    const folder = spaceFolder(space, focus, panes);
    if (!folder) return [];
    const tabs = new Set(space.tabs.map((tab) => tab.id));
    const factory = panes.find(
      (p) => tabs.has(p.tab) && p.mod === "sheep-factory",
    );
    return [
      {
        id: space.id,
        folder,
        factory,
        viewing:
          space.active &&
          space.tabs.some((t) => t.active && t.id === factory?.tab),
      },
    ];
  });
}

export function destination(item) {
  if (!item) return null;
  if (item.runId)
    return { runId: item.runId, state: item.state, version: item.version };
  return { kind: item.kind, id: item.id, comparison: item.comparison };
}

export function viewingProject(spaces, visible, projectId) {
  return (
    visible?.projectId === projectId &&
    spaces.some(
      (space) => space.viewing && space.factory?.pane === visible.pane,
    )
  );
}

export function decisionUpdate(before, project) {
  if (!project.decisions) return { items: [], baseline: null };
  const deliveries = new Set(),
    comparisons = new Set();
  const items = [];
  for (const item of project.decisions) {
    const key = JSON.stringify(destination(item));
    const previous = item.runId ? before?.deliveries : before?.comparisons;
    (item.runId ? deliveries : comparisons).add(key);
    if (previous && !previous.has(key)) items.push(item);
  }
  return {
    items,
    baseline: {
      deliveries,
      comparisons: project.changesUnknown ? before?.comparisons : comparisons,
    },
  };
}

export function decisionCount(project) {
  return project.changesUnknown ? "?" : project.decisions?.length;
}

export function summary(project) {
  if (!project.decisions)
    return project.projectId ? "Open Inbox" : "Open setup";
  const count = project.decisions.length;
  return (
    [
      project.changesUnknown && "Factory change count unavailable",
      count && (count === 1 ? "1 needs you" : count + " need you"),
      project.running && project.running + " running",
    ]
      .filter(Boolean)
      .join(" · ") || "No active runs"
  );
}

export function openSpace(space, project, item, run, share, remove = false) {
  const target = {
    space: space.id,
    root: project.root,
    projectId: project.projectId,
  };
  const request = {
    ...target,
    ...(remove && { remove: true }),
    decision: destination(item),
    expires: Date.now() + 30000,
  };
  if (space.factory) {
    share(routeKey, request);
    run("pane.focus", { pane: space.factory.pane });
  } else {
    run("tab.new", {
      name: "Sheep Factory",
      space: space.id,
      mod: "sheep-factory",
      props: { factorySpace: target },
    });
    if (item || remove) share(routeKey, request);
  }
}

export function reviewTarget(data, target) {
  if (!target || !data.showActivity) return null;
  if (target.runId)
    return data.runs.find(
      (r) =>
        r.runId === target.runId &&
        r.version === target.version &&
        r.state === target.state,
    );
  return data.changes?.find(
    (c) =>
      c.kind === target.kind &&
      c.id === target.id &&
      c.comparison === target.comparison,
  );
}

function shorten(text) {
  return text.length <= 40
    ? text
    : text.slice(0, 40).replace(/\s+\S*$/, "") + "…";
}

export function viewerRuns(terminalList, viewer) {
  const runs = new Map();
  if (!viewer) return runs;
  for (const terminal of terminalList) {
    const argv = Array.isArray(terminal.argv) ? terminal.argv : [];
    const at = argv[1] === viewer ? argv.indexOf("--run") : -1;
    const runId =
      terminal.labels?.["factory.viewer"] ?? (at > 1 ? argv[at + 1] : null);
    if (typeof runId !== "string" || !terminal.address) continue;
    if (!runs.has(runId)) runs.set(runId, new Set());
    runs.get(runId).add(terminal.address);
  }
  return runs;
}

export function runSpacePlan(
  rows,
  spaceList,
  paneList,
  terminalList,
  launch,
  opened,
) {
  const runs = viewerRuns(terminalList, launch.viewer);
  const shown = new Map();
  for (const pane of paneList)
    for (const [runId, addresses] of runs)
      if (pane.terminal && addresses.has(pane.terminal)) {
        if (!shown.has(runId)) shown.set(runId, []);
        shown.get(runId).push(pane);
      }
  const open = [],
    close = [],
    released = new Set(),
    projects = new Set();
  for (const row of rows.values()) {
    const project = row.project;
    for (const runId of project.released ?? []) released.add(runId);
    if (!launch.viewer || !launch.node || projects.has(project.projectId))
      continue;
    projects.add(project.projectId);
    for (const run of project.runTabs ?? []) {
      if (shown.has(run.runId) || opened.has(run.runId)) continue;
      open.push({
        runId: run.runId,
        args: {
          name: "Run · " + (shorten(run.title) || run.runId),
          folder: run.worktree,
          tab: "Steps",
          argv: [
            launch.node,
            launch.viewer,
            "--run",
            run.runId,
            "--home",
            project.home,
            "--project",
            project.root,
          ],
          focus: false,
        },
      });
    }
  }
  const spaceOf = new Map(
    spaceList.flatMap((space) => space.tabs.map((tab) => [tab.id, space.id])),
  );
  for (const runId of released) {
    const ours = shown.get(runId);
    if (!ours) continue;
    for (const space of new Set(ours.map((pane) => spaceOf.get(pane.tab)))) {
      if (!space) continue;
      const inSpace = (pane) => spaceOf.get(pane.tab) === space;
      const mine = ours.filter(inSpace);
      if (mine.length === paneList.filter(inSpace).length)
        close.push({
          command: "space.close",
          args: { id: space, confirmed: true },
        });
      else
        for (const pane of mine)
          close.push({ command: "pane.close", args: { pane: pane.pane } });
    }
  }
  return { open, close };
}

export function runSpace(folder, project) {
  return !!project.home && folder.startsWith(project.home + "/delivery-");
}

export function groupRunSpaces(list, rows) {
  for (const parent of list) {
    if (parent.w.machine || parent.g?.linked) continue;
    const row = rows.get(parent.w.id);
    if (!row?.project.runTabs?.length || runSpace(row.folder, row.project))
      continue;
    for (const { worktree } of row.project.runTabs) {
      const child = list.find((r) => !r.w.machine && r.w.folder === worktree);
      if (!child || child === parent || (child.g && !child.g.linked)) continue;
      const repo = parent.g?.repo ?? child.g?.repo ?? row.project.projectId;
      parent.g ??= { repo, linked: false, name: "", branch: "" };
      child.g ??= { repo, linked: true, name: "", branch: "" };
    }
  }
}
