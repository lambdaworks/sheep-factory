import assert from "node:assert/strict";
import { test } from "node:test";
import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { workspace } from "../support/checkout.ts";
import { localCore } from "../support/core.ts";
import { panelElements } from "../support/panel-elements.ts";
import { seed } from "../../src/delivery/demo.ts";
import { resolveFactory } from "../../src/factory/resolve.ts";
import { importFactory, active } from "../../src/factory/revisions.ts";
import { mutate, panelCommand } from "../../src/panel/bridge.ts";
import { manage } from "../../src/projects/registry.ts";
import { spaceActivity } from "../../src/panel/spaces.ts";

test("upgrading keeps both previous alert choices and enables new projects only", (t) => {
  const { root, open } = workspace(t);
  const folders = [
    join(root, "quiet"),
    join(root, "alerts"),
    join(root, "new"),
  ] as const;
  for (const folder of folders) seed(folder, { factory: true });
  const [quiet, alerts, fresh] = folders;
  const store = open(quiet);
  importFactory(store, resolveFactory(join(quiet, ".factory")), true);
  const other = open(alerts);
  importFactory(other, resolveFactory(join(alerts, ".factory")), true);
  manage(other, "counts", "on");
  store.db.exec(
    "ALTER TABLE project_settings DROP COLUMN activity; PRAGMA user_version=30",
  );
  const before = spaceActivity(store.root, folders);
  assert.ok(before[0] && !("running" in before[0]));
  assert.ok(before[1] && "running" in before[1] && before[1].running === 0);
  const next = open(fresh);
  assert.deepEqual(spaceActivity(store.root, folders), before);
  const settings = next.db
    .prepare("SELECT counts,activity FROM project_settings ORDER BY rowid")
    .all();
  assert.deepEqual(
    settings.map((row) => [row.counts, row.activity]),
    [
      [0, 0],
      [1, 1],
      [0, 1],
    ],
  );
});

test("Settings changes only this checkout's local counts and the switcher only displays opted-in totals", async (t) => {
  const { actions, labels, element } = panelElements(t);
  const { visualEditor } = await import(
    new URL("../../mod/views/visual-editor.js", import.meta.url).href
  );
  const { projectList } = await import(
    new URL("../../mod/views/projects.js", import.meta.url).href
  );
  const { core } = localCore();
  const { root, open } = workspace(t);
  const directory = join(root, "reminders");
  seed(directory, { factory: true });
  const store = open(directory);
  const { revision } = importFactory(
    store,
    resolveFactory(join(directory, ".factory")),
    true,
  );
  const send = (action: object) =>
    mutate(store, core, {
      version: 1,
      projectId: store.projectId,
      requestId: randomUUID(),
      ...action,
    });
  const { token } = send({
    command: "saveFactoryDraft",
    source: revision,
    token: null,
    edits: [{ path: "stages/implement.md", content: "Keep this draft." }],
  });
  const input = (value: string) => ({ value: () => value });
  const visual = {
    index: 1,
    form: { stages: [] },
    inputs: {
      name: input("Example"),
      model: input("gpt-5"),
      reasoning: input("medium"),
      attempts: input("3"),
    },
  };
  const read = () => panelCommand(store.root, core, "blueprint").result;
  const state = { data: read(), online: true, editing: true, pending: false };
  const requests: object[] = [];
  const view = {
    state,
    factoryEdit: { visual },
    search: input(""),
    visited: new Map(),
    submit: (_: unknown, action: object) => {
      requests.push(action);
      send(action);
    },
  };
  function settings() {
    actions.clear();
    labels.length = 0;
    state.data = read();
    visualEditor(view, element("body"));
    assert.match(labels.join(" "), /Project counts on this Mac/);
    assert.match(labels.join(" "), /Activity & notifications/);
    assert.equal(state.data.factoryDraft.token, token);
    assert.equal(state.data.activeRevision, revision);
    return state.data.showProjectCounts;
  }
  function switcher() {
    actions.clear();
    labels.length = 0;
    const data = panelCommand(store.root, core, "projects").result;
    projectList(
      { ...view, state: { ...state, picker: { data } } },
      element("body"),
    );
    assert.ok(
      ![...actions.keys()].some((id) => id.startsWith("project-counts")),
    );
    const copy = labels.join(" ");
    assert.doesNotMatch(copy, /Counts private|Share counts|Hide counts/);
    return copy;
  }
  assert.equal(settings(), false);
  assert.equal(state.data.showActivity, true);
  actions.get("project-activity-off")!();
  assert.equal(settings(), false);
  assert.equal(state.data.showActivity, false);
  actions.get("project-counts-off")!();
  assert.doesNotMatch(switcher(), /deliveries|need attention/);
  state.pending = true;
  settings();
  actions.get("project-counts-on")!();
  actions.get("project-activity-on")!();
  assert.deepEqual(requests, [{ command: "activity", value: "off" }]);
  state.pending = false;
  settings();
  actions.get("project-counts-on")!();
  assert.equal(settings(), true);
  assert.equal(state.data.showActivity, false);
  assert.match(switcher(), /0 deliveries · 0 need attention/);
  settings();
  actions.get("project-counts-off")!();
  assert.equal(settings(), false);
  actions.get("project-activity-on")!();
  assert.equal(settings(), false);
  assert.equal(state.data.showActivity, true);
  assert.doesNotMatch(switcher(), /deliveries|need attention/);
  assert.deepEqual(requests, [
    { command: "activity", value: "off" },
    { command: "counts", value: "on" },
    { command: "counts", value: "off" },
    { command: "activity", value: "on" },
  ]);
  assert.equal(active(store).generation, 1);
});
