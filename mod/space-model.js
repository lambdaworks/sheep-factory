export const routeKey = "sheep-factory.route";

export const visibleKey = "sheep-factory.visible";

export function spaceFolder(space, focus, panes) {
  if (!space || space.machine) return "";
  const tab = space.tabs.find((t) => t.active);
  const cwd =
    (tab && focus?.space === space.id && focus.tab === tab.id && focus.cwd) ||
    (tab && panes.find((p) => p.tab === tab.id && p.focused)?.cwd) ||
    space.folder;
  return cwd?.startsWith?.("/") ? cwd : "";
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
  if (!target || !data.showProjectCounts) return null;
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
