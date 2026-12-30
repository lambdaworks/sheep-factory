import assert from "node:assert/strict";
import { test } from "node:test";
import { existsSync, mkdirSync, renameSync } from "node:fs";
import { join } from "node:path";
import { seed } from "../../src/delivery/demo.ts";
import { create, decide, drive } from "../../src/delivery/engine.ts";
import { load } from "../../src/delivery/records.ts";
import { git } from "../../src/delivery/git.ts";
import { importFactory } from "../../src/factory/revisions.ts";
import { resolveFactory } from "../../src/factory/resolve.ts";
import { panelProjects, spaceActivity } from "../../src/panel/spaces.ts";
import { manage } from "../../src/projects/registry.ts";
import { workspace } from "../support/checkout.ts";
import { localCore } from "../support/core.ts";
import { panelElements } from "../support/panel-elements.ts";

const model = await import(
  new URL("../../mod/space-model.js", import.meta.url).href
);

test("Projects offers setup for current and other unbound checkouts only", async (t) => {
  const { actions, labels, element } = panelElements(t);
  const { projectList } = await import(
    new URL("../../mod/views/projects.js", import.meta.url).href
  );
  const projects = ["current", "fresh", "active", "missing"].map(
    (projectId) => ({
      root: "/" + projectId,
      projectId,
      revision: projectId === "active" ? "abc" : null,
      available: projectId !== "missing",
    }),
  );
  const selected: object[] = [];
  projectList(
    {
      state: {
        online: true,
        data: projects[0],
        picker: { data: { projectId: "current", directory: { projects } } },
      },
      search: { value: () => "" },
      visited: new Map(),
      switchProject: (_: unknown, entry: object) => selected.push(entry),
    },
    element("body"),
  );
  assert.equal(labels.filter((label) => label === "Set up factory").length, 2);
  assert.equal(labels.filter((label) => label === "Open").length, 1);
  assert.ok(!actions.has("project-missing"));
  actions.get("project-current")!();
  actions.get("project-fresh")!();
  assert.deepEqual(selected, projects.slice(0, 2));
});

test("setup discovers committed local spaces once without enrolling or writing files", (t) => {
  const { root, open } = workspace(t);
  const home = join(root, "state");
  const first = join(root, "first");
  const fresh = join(root, "fresh project");
  const nested = join(fresh, "nested");
  const empty = join(root, "empty");
  seed(first, { factory: true });
  seed(fresh);
  mkdirSync(nested);
  mkdirSync(empty);
  git(empty, "init", "-q");
  const folders = [nested, fresh, first, empty, root];
  assert.deepEqual(spaceActivity(home, folders), [
    { root: fresh, setup: true },
    { root: fresh, setup: true },
    { root: first },
    null,
    null,
  ]);
  assert.ok(!existsSync(home));
  const store = open(first);
  importFactory(store, resolveFactory(join(first, ".factory")), true);
  const directory = panelProjects(store, folders);
  assert.deepEqual(
    directory.projects.map((p) => p.root),
    [first, fresh],
  );
  assert.equal(
    store.db.prepare("SELECT count(*) AS n FROM projects").get()?.n,
    1,
  );
  assert.ok(!existsSync(join(fresh, ".factory")));
  const other = open(fresh);
  assert.deepEqual(directory.projects[1], {
    root: fresh,
    available: true,
    projectId: other.projectId,
    revision: null,
  });
  assert.deepEqual(panelProjects(store, folders), directory);
  assert.equal(panelProjects(other, folders).projects.length, 2);
  renameSync(fresh, join(root, "moved"));
  seed(fresh);
  assert.deepEqual(spaceActivity(home, [fresh]), [null]);
  assert.equal(panelProjects(store, folders).projects.length, 1);
});

test("space discovery leaves checkouts alone and shows activity by default after setup", (t) => {
  const { root, open } = workspace(t);
  const project = join(root, "reminders"),
    other = join(root, "private"),
    home = join(root, "state");
  seed(project, { factory: true });
  seed(other, { factory: true });
  const folders = [
    join(project, ".factory"),
    other,
    root,
    join(root, "deleted"),
  ];
  assert.deepEqual(spaceActivity(home, folders), [
    { root: project },
    { root: other },
    null,
    null,
  ]);
  assert.ok(!existsSync(home));
  const store = open(project);
  const { revision } = importFactory(
    store,
    resolveFactory(join(project, ".factory")),
    true,
  );
  create(store, "retry");
  const retry = load(store, "retry");
  const privateProject = {
    root: project,
    projectId: store.projectId,
    home: store.root,
    runTabs: [
      {
        runId: "retry",
        title: retry.task.task.slice(0, 80),
        worktree: retry.work,
      },
    ],
    released: [],
  };
  assert.deepEqual(spaceActivity(home, folders), [
    { ...privateProject, running: 1, decisions: [] },
    { root: other },
    null,
    null,
  ]);
  assert.equal(
    store.db.prepare("select count(*) as n from projects").get()?.n,
    1,
  );
  manage(store, "counts", "off");
  const [before] = spaceActivity(home, folders);
  assert.deepEqual(before, { ...privateProject, running: 1, decisions: [] });
  const run = drive(store, localCore().core, "retry");
  assert.equal(run.state, "await_owner");
  const [after] = spaceActivity(home, folders);
  const baseline = model.decisionUpdate(undefined, before).baseline;
  const { items: decisions, baseline: next } = model.decisionUpdate(
    baseline,
    after,
  );
  assert.equal(decisions.length, 1);
  assert.equal(decisions[0].runId, "retry");
  assert.equal(decisions[0].version, run.version);
  assert.equal(model.summary(after), "1 needs you");
  assert.deepEqual(model.decisionUpdate(next, after).items, []);
  assert.deepEqual(model.decisionUpdate(undefined, after).items, []);
  assert.equal(model.decisionUpdate(next, privateProject).baseline, null);
  store.db
    .prepare("INSERT INTO improvement_events VALUES(?,?,?,?,?,?,?)")
    .run(
      store.projectId,
      revision,
      "bad",
      "draft",
      "unverified",
      new Date().toISOString(),
      "{}",
    );
  const [unknown] = spaceActivity(home, [project]);
  assert.deepEqual(unknown, { ...after, changesUnknown: true });
  assert.equal(model.decisionCount(unknown), "?");
  assert.match(model.summary(unknown), /unavailable.*1 needs you/);
  manage(store, "activity", "off");
  manage(store, "counts", "on");
  assert.deepEqual(spaceActivity(home, [project]), [privateProject]);
  manage(store, "activity", "on");
  assert.deepEqual(spaceActivity(home, [project]), [unknown]);
  renameSync(other, join(root, "saved"));
  renameSync(project, other);
  seed(project, { factory: true });
  assert.deepEqual(spaceActivity(home, [project]), [null]);
});

test("a Factory tab keeps its space's live checkout when its launch folder belongs to another project", () => {
  const marker = {
    id: "marker",
    folder: "/marketing",
    tabs: [{ id: "a" }, { id: "b" }, { id: "factory", active: true }],
  };
  const panes = [
    { tab: "elsewhere", cwd: "/marketing", focused: true },
    { tab: "a", cwd: "/marker.club", focused: true },
    { tab: "b", cwd: "/marker.club", focused: false },
    { tab: "factory", pane: "p", mod: "sheep-factory", focused: true },
  ];
  const [space] = model.localSpaces([marker], panes);
  assert.equal(space.folder, "/marker.club");
  assert.equal(space.factory.pane, "p");
  const split = [...panes, { tab: "b", cwd: "/other" }];
  assert.deepEqual(model.localSpaces([marker], split), []);
  assert.equal(
    model.localSpaces([marker], panes.slice(3))[0].folder,
    "/marketing",
  );
});

test("a background space uses the selected tab even when no pane has focus", () => {
  const space = {
    id: "background",
    folder: "/factory",
    tabs: [{ id: "previous" }, { id: "selected", active: true }],
  };
  const panes = [
    { tab: "previous", cwd: "/factory" },
    { tab: "selected", cwd: "/plain", focused: false },
  ];
  const focus = { space: "other", tab: "other", cwd: "/factory" };
  assert.equal(model.spaceFolder(space, focus, panes), "/plain");
  panes.push({ tab: "selected", cwd: "/plain" });
  assert.equal(model.spaceFolder(space, focus, panes), "/plain");
  panes.push({ tab: "selected", cwd: "/factory" });
  assert.equal(model.spaceFolder(space, focus, panes), "");
});

test("indicators stay local and reuse the matching space's tab without sending task text", () => {
  const local = {
    id: "s1",
    folder: "/repo",
    active: true,
    tabs: [{ id: "a", active: true }, { id: "b" }],
  };
  const panes = [
    { tab: "elsewhere", pane: "foreign", mod: "sheep-factory" },
    { tab: "b", cwd: "/inactive", focused: true },
    { tab: "a", cwd: "/other-pane", focused: false },
    { tab: "a", cwd: "/checkout", focused: true },
  ];
  const rows = model.localSpaces([local, { ...local, machine: "ssh" }], panes);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].folder, "/checkout");
  assert.equal(
    model.localSpaces([local], panes, {
      space: "s1",
      tab: "a",
      cwd: "/terminal",
    })[0].folder,
    "/terminal",
  );
  assert.equal(
    model.localSpaces([local], panes.slice(0, -1), {
      space: "s1",
      tab: "b",
      cwd: "/inactive",
    })[0].folder,
    "/other-pane",
  );
  const project = { projectId: "p1", root: "/checkout" };
  const calls: unknown[] = [];
  const record = (...args: unknown[]) => calls.push(args);
  model.openSpace(rows[0], project, null, record, record);
  assert.deepEqual(calls.splice(0), [
    [
      "tab.new",
      {
        name: "Sheep Factory",
        space: "s1",
        mod: "sheep-factory",
        props: { factorySpace: { ...project, space: "s1" } },
      },
    ],
  ]);
  const [existing] = model.localSpaces(
    [local],
    [...panes, { tab: "b", pane: "target", mod: "sheep-factory" }],
  );
  const run = {
    runId: "id",
    state: "inspection",
    version: 2,
    title: "private title",
  };
  model.openSpace(existing, project, run, record, record);
  assert.deepEqual(calls.at(-1), ["pane.focus", { pane: "target" }]);
  assert.ok(!JSON.stringify(calls).includes(run.title));
  const change = { kind: "benchmark", comparison: "digest", id: "experiment" };
  const data = { runs: [run], changes: [change], showActivity: true };
  for (const item of [run, change])
    assert.equal(model.reviewTarget(data, model.destination(item)), item);
  assert.ok(!model.reviewTarget(data, { ...run, version: 1 }));
  assert.ok(!model.reviewTarget(data, { ...change, comparison: "old" }));
  assert.ok(!model.reviewTarget({ ...data, showActivity: false }, run));
});

test("only the project shown in the active Factory pane suppresses notifications", () => {
  const space = {
    id: "s",
    folder: "/first",
    active: true,
    tabs: [{ id: "tab", active: true }],
  };
  const panes = [{ tab: "tab", pane: "p", mod: "sheep-factory" }];
  const rows = model.localSpaces([space], panes);
  const visible = { pane: "p", projectId: "second" };
  assert.equal(model.viewingProject(rows, visible, "first"), false);
  assert.equal(model.viewingProject(rows, visible, "second"), true);
  assert.equal(
    model.viewingProject(rows, { ...visible, pane: "old" }, "second"),
    false,
  );
  const hidden = model.localSpaces([{ ...space, active: false }], panes);
  assert.equal(model.viewingProject(hidden, visible, "second"), false);
});

test("missing comparison evidence keeps the last verified baseline while deliveries advance", () => {
  const change = { kind: "benchmark", id: "check", comparison: "a" };
  const updated = { ...change, comparison: "b" };
  const gate = { runId: "run", version: 1, state: "await_gate" };
  const first = model.decisionUpdate(undefined, { decisions: [change] });
  const gap = { changesUnknown: true, decisions: [gate] };
  const during = model.decisionUpdate(first.baseline, gap);
  assert.deepEqual(during.items, [gate]);
  const again = model.decisionUpdate(during.baseline, gap);
  assert.deepEqual(again.items, []);
  const recovered = { decisions: [gate, change] };
  assert.deepEqual(model.decisionUpdate(again.baseline, recovered).items, []);
  assert.deepEqual(
    model.decisionUpdate(again.baseline, { decisions: [gate, updated] }).items,
    [updated],
  );
  assert.deepEqual(
    model.decisionUpdate(
      model.decisionUpdate(undefined, gap).baseline,
      recovered,
    ).items,
    [],
  );
});

test("run tabs follow active runs, resolve worktree folders and release removed worktrees", (t) => {
  const { root, open } = workspace(t);
  const project = join(root, "reminders"),
    home = join(root, "state");
  seed(project, { factory: true });
  const store = open(project);
  importFactory(store, resolveFactory(join(project, ".factory")), true);
  create(store, "watched");
  const run = drive(store, localCore().core, "watched");
  assert.equal(run.state, "await_owner");
  type Activity = {
    root: string;
    runTabs: { runId: string; worktree: string }[];
    released: string[];
  };
  const [inside] = spaceActivity(home, {
    folders: [run.work],
    runs: [],
  }) as Activity[];
  assert.equal(inside!.root, project);
  assert.deepEqual(
    inside!.runTabs.map((r) => r.runId),
    ["watched"],
  );
  assert.equal(inside!.runTabs[0]!.worktree, run.work);
  assert.deepEqual(inside!.released, []);
  decide(store, "watched", run.gate!, "discard", "Not needed");
  assert.ok(!existsSync(run.work));
  const [after] = spaceActivity(home, {
    folders: [project],
    runs: ["watched", "elsewhere"],
  }) as Activity[];
  assert.deepEqual(after!.runTabs, []);
  assert.deepEqual(after!.released, ["watched"]);
  assert.throws(
    () => spaceActivity(home, { folders: [project], runs: ["../x"] }),
    /run IDs/,
  );
});

test("run spaces nest under their local checkout while Git is pending", () => {
  const worktree = "/state/delivery-1/work";
  const project = {
    root: "/repo",
    home: "/state",
    projectId: "p",
    runTabs: [{ worktree }],
  };
  const rows = new Map([
    ["viewer", { folder: worktree, project }],
    ["parent", { folder: "/repo", project }],
  ]);
  const space = (id: string, folder: string, machine = "") => ({
    w: { id, folder, machine },
    g: null as { repo: string; linked: boolean } | null,
  });
  const orphan = space("viewer", worktree);
  const other = space("other", worktree + "-other");
  const remote = space("remote", worktree, "server");
  const parent = space("parent", "/repo");
  model.groupRunSpaces([orphan, other, remote], rows);
  assert.equal(orphan.g, null);
  const local = space("viewer", worktree);
  model.groupRunSpaces([local, other, remote, parent], rows);
  assert.equal(remote.g, null);
  assert.equal(other.g, null);
  assert.equal(parent.g?.linked, false);
  assert.equal(local.g?.linked, true);
  assert.equal(local.g?.repo, parent.g?.repo);
  const git = { linked: false, repo: "git-repo", branch: "release" };
  parent.g = git;
  const fresh = space("fresh", worktree);
  model.groupRunSpaces([parent, fresh], rows);
  assert.equal(parent.g, git);
  assert.equal(fresh.g?.repo, git.repo);
});

test("run space plans open each active run once and close only viewer panes after release", () => {
  const launch = { node: "/node", viewer: "/factory/src/panel/run-panes.ts" };
  const viewer = (address: string, runId: string, step?: string) => ({
    address,
    argv: [
      "/node",
      launch.viewer,
      "--run",
      runId,
      "--home",
      "/state",
      ...(step ? ["--step", step] : []),
    ],
  });
  const project = (runTabs: object[], released: string[] = []) => ({
    folder: "/repo",
    project: {
      root: "/repo",
      projectId: "p",
      home: "/state",
      runTabs,
      released,
    },
  });
  const active = {
    runId: "new",
    title: "Fix duplicate reminders after retrying a lost save response",
    worktree: "/state/delivery-1/work",
  };
  const rows = new Map([
    ["s1", project([active])],
    ["s2", project([active])],
  ]);
  const opened = new Set<string>();
  const first = model.runSpacePlan(rows, [], [], [], launch, opened);
  assert.deepEqual(first.open, [
    {
      runId: "new",
      args: {
        name: "Run · Fix duplicate reminders after retrying…",
        folder: active.worktree,
        tab: "Steps",
        argv: [
          "/node",
          launch.viewer,
          "--run",
          "new",
          "--home",
          "/state",
          "--project",
          "/repo",
        ],
        focus: false,
      },
    },
  ]);
  assert.deepEqual(first.close, []);
  opened.add("new");
  assert.deepEqual(
    model.runSpacePlan(rows, [], [], [], launch, opened).open,
    [],
  );
  assert.deepEqual(
    model.runSpacePlan(
      rows,
      [],
      [],
      [],
      { node: "/node", viewer: null },
      new Set(),
    ).open,
    [],
  );

  const terminals = [
    viewer("t1", "old"),
    viewer("t2", "old", "e1"),
    viewer("t3", "mixed"),
    { address: "t4", argv: ["/bin/zsh"] },
    { address: "t5", labels: { "factory.viewer": "kept" } },
  ];
  const panes = [
    { pane: "p1", tab: "a", terminal: "t1" },
    { pane: "p2", tab: "a", terminal: "t2" },
    { pane: "p3", tab: "b", terminal: "t3" },
    { pane: "p4", tab: "b", terminal: "t4" },
    { pane: "p5", tab: "c", terminal: "t5" },
  ];
  assert.deepEqual(
    [...model.viewerRuns(terminals, launch.viewer).keys()],
    ["old", "mixed", "kept"],
  );
  const spaceList = [
    { id: "run-old", tabs: [{ id: "a" }] },
    { id: "run-mixed", tabs: [{ id: "b" }] },
    { id: "run-kept", tabs: [{ id: "c" }] },
  ];
  const released = new Map([["s1", project([], ["old", "mixed"])]]);
  assert.deepEqual(
    model.runSpacePlan(released, spaceList, panes, terminals, launch, new Set())
      .close,
    [
      { command: "space.close", args: { id: "run-old", confirmed: true } },
      { command: "pane.close", args: { pane: "p3" } },
    ],
  );
  const home = { home: "/state" };
  assert.equal(model.runSpace("/state/delivery-1/work", home), true);
  assert.equal(model.runSpace("/repo", home), false);
  assert.equal(model.runSpace("/state/delivery-1/work", {}), false);
});

test("the run page finds the run tab by its viewer label", async () => {
  const { viewerTab } = await import(
    new URL("../../mod/model.js", import.meta.url).href
  );
  const terminals = [
    { address: "t1", labels: { "factory.viewer": "run-a" } },
    { address: "t2", labels: { "factory.execution": "e1" } },
  ];
  const panes = [
    { pane: "p0", tab: "mine", terminal: null },
    { pane: "p1", tab: "viewer", terminal: "t1" },
    { pane: "p2", tab: "job", terminal: "t2" },
  ];
  assert.equal(viewerTab("run-a", terminals, panes), "viewer");
  assert.equal(viewerTab("run-b", terminals, panes), null);
});
