import { test } from "node:test";
import assert from "node:assert/strict";
import { panelElements } from "../support/panel-elements.ts";

test("Setup imports the reviewed revision and links only the selected enrollment", async (t) => {
  const { labels, element, actions } = panelElements(t);
  const load = (file: string) =>
    import(new URL("../../mod/views/" + file + ".js", import.meta.url).href);
  const { factorySetup } = await load("setup");
  const { machineDialog } = await load("machines");
  const { destinationKey } = await load("project-model");
  const requests: unknown[] = [];
  const preview = {
    directory: "/example",
    revision: "one",
    workers: 3,
    prompts: 1,
    checks: ["node --test"],
  };
  const snapshot = {
    machine: "Mac mini",
    identity: "first",
    at: "2026-12-01T08:00:00Z",
    capabilities: ["status"],
    runs: [],
  };
  const entry = {
    name: "studio",
    projectId: "remote",
    target: "lab",
    linked: false,
    snapshot,
  };
  const picker = {
    choice: destinationKey(entry),
    remote: null as string | null,
    data: {
      refreshed: snapshot.at,
      directory: {
        used: 1,
        limit: 4,
        unlimited: false,
        project: { used: 1, limit: 2, unlimited: false },
        destinations: [entry],
      },
    },
  };
  const state = {
    data: { root: "/reminders" },
    setup: "import",
    online: true,
    picker,
    importPreview: preview,
  };
  const view = {
    state,
    submit: (_: unknown, request: unknown) => requests.push(request),
  };
  function render() {
    labels.length = 0;
    actions.clear();
    if (state.setup === "machines") machineDialog(view);
    else factorySetup(view, element("body"), !state.online);
    return labels.join(" ");
  }
  assert.match(render(), /External files are read-only/);
  actions.get("import-and-review")!();
  assert.equal(requests.length, 0);
  preview.directory = "/reminders/.factory";
  assert.match(render(), /3 workers and 1 stage prompt found.*node --test/);
  actions.get("import-and-review")!();
  assert.deepEqual(requests.pop(), {
    command: "import",
    directory: "/reminders/.factory",
    revision: "one",
  });
  Object.assign(preview, {
    executable: false,
    files: ["factory.yaml", "runners/mac.yaml"],
    diagnostics: [
      { file: "runners/mac.yaml", field: "/", message: "Runner unavailable." },
    ],
  });
  assert.match(render(), /Source only.*runners\/mac.yaml.*Runner unavailable/);
  actions.get("import-and-review")!();
  assert.deepEqual(requests.pop(), {
    command: "import",
    directory: "/reminders/.factory",
    revision: "one",
  });
  Object.assign(preview, {
    diagnostics: [
      {
        file: "imports/shared.yml",
        code: "unresolved",
        message: "Unavailable offline.",
      },
    ],
    files: ["imports/shared.yml"],
  });
  assert.match(render(), /Unresolved import.*imports\/shared.yml.*Open source/);
  Object.assign(preview, {
    executable: true,
    diagnostics: [
      { file: "factory.yaml", code: "warning", message: "Use workerDefaults." },
    ],
  });
  assert.match(render(), /Warning.*Use workerDefaults.*Edit workflow/);
  const starter = { destination: "" };
  Object.assign(view, {
    starter,
    setup: () => {
      state.setup = "create";
    },
  });
  Object.assign(preview, { empty: true, directory: "/reminders/empty" });
  assert.match(render(), /This folder is empty.*Use this folder/);
  actions.get("import-and-review")!();
  assert.equal(starter.destination, "/reminders/empty");
  assert.equal(state.setup, "create");
  assert.deepEqual(requests, []);
  state.setup = "machines";
  const machines = render();
  assert.match(machines, /1 of 4 working/);
  assert.match(machines, /PARALLEL RUNS reminders on this Mac/);
  assert.match(machines, /2 at once/);
  assert.match(machines, /All projects on this Mac/);
  Object.assign(state, { menu: "parallel-parallel" });
  render();
  actions.get("parallel-parallel-unlimited")!();
  assert.deepEqual(requests.pop(), { command: "parallel", value: "unlimited" });
  Object.assign(state, { menu: "parallel-limit" });
  render();
  actions.get("parallel-limit-8")!();
  assert.deepEqual(requests.pop(), { command: "limit", value: "8" });
  Object.assign(state, { menu: null });
  render();
  actions.get("link-machine")!();
  assert.deepEqual(requests.pop(), {
    command: "linkMachine",
    name: "studio",
    project: "remote",
    identity: "first",
  });
  snapshot.identity = "second";
  render();
  actions.get("link-machine")!();
  assert.deepEqual(requests, []);
  picker.remote = picker.choice;
  entry.linked = true;
  assert.match(render(), /Enrollment changed/);
  picker.remote = destinationKey(entry);
  assert.match(render(), /No runs were recorded/);
  assert.ok(!actions.has("link-machine"));
  actions.get("refreshHelp")!();
  assert.match(render(), /remote status studio/);
  picker.remote = null;
  render();
  actions.get("expand-machine-studio")!();
  assert.match(render(), /Compatibility/);
  actions.get("machine-compatibility-studio")!();
  assert.match(render(), /Machine compatibility.*Incompatible/);
  assert.deepEqual(requests, []);
});
