import { test } from "node:test";
import assert from "node:assert/strict";
import { panelElements } from "../support/panel-elements.ts";
import { examples } from "../../src/improve/replay.ts";

test("Setup keeps sample scenarios local, imports the reviewed revision and links only the selected enrollment", async (t) => {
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
      directory: { used: 1, limit: 2, destinations: [entry] },
    },
  };
  const state = {
    data: { root: "/reminders" },
    setup: "demo",
    scenario: 0,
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
    else
      factorySetup(
        view,
        element("body"),
        { examples: examples() },
        !state.online,
      );
    return labels.join(" ");
  }
  assert.match(render(), /2 of 9.*0 of 7/);
  actions.get("scenario-1")!();
  assert.match(render(), /2 of 9.*2 of 7/);
  assert.deepEqual(requests, []);
  state.setup = "import";
  assert.match(render(), /3 workers and 1 stage prompt found.*node --test/);
  actions.get("import-and-review")!();
  assert.deepEqual(requests.pop(), {
    command: "import",
    directory: "/example",
    revision: "one",
  });
  state.setup = "machines";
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
  assert.deepEqual(requests, []);
});
