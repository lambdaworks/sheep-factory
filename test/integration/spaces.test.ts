import assert from "node:assert/strict";
import { test } from "node:test";
import { existsSync, mkdirSync, renameSync } from "node:fs";
import { join } from "node:path";
import { seed } from "../../src/delivery/demo.ts";
import { create, drive } from "../../src/delivery/engine.ts";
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

test("space discovery does not enroll checkouts and reports only opted-in decisions", (t) => {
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
  const privateProject = { root: project, projectId: store.projectId };
  create(store, "retry");
  assert.deepEqual(spaceActivity(home, folders), [
    privateProject,
    { root: other },
    null,
    null,
  ]);
  assert.equal(
    store.db.prepare("select count(*) as n from projects").get()?.n,
    1,
  );
  manage(store, "counts", "on");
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
  manage(store, "counts", "off");
  assert.deepEqual(spaceActivity(home, [project]), [privateProject]);
  renameSync(other, join(root, "saved"));
  renameSync(project, other);
  seed(project, { factory: true });
  assert.deepEqual(spaceActivity(home, [project]), [null]);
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
    local.folder,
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
  const data = { runs: [run], changes: [change], showProjectCounts: true };
  for (const item of [run, change])
    assert.equal(model.reviewTarget(data, model.destination(item)), item);
  assert.ok(!model.reviewTarget(data, { ...run, version: 1 }));
  assert.ok(!model.reviewTarget(data, { ...change, comparison: "old" }));
  assert.ok(!model.reviewTarget({ ...data, showProjectCounts: false }, run));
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
