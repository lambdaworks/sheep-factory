import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { fileURLToPath } from "node:url";
import { seed } from "../../src/delivery/demo.ts";
import { git } from "../../src/delivery/git.ts";
import { importFactory } from "../../src/factory/revisions.ts";
import { resolveFactory } from "../../src/factory/resolve.ts";
import { mcpFactoryEdit, visualFactory } from "../../src/factory/visual.ts";
import { approve, requireMcp, workerServers } from "../../src/mcp/approvals.ts";
import { mcpPanel } from "../../src/mcp/panel.ts";
import {
  approveServer,
  listServers,
  machineReadiness,
  mcpOperation,
  revokeServer,
  setSecret,
} from "../../src/mcp/service.ts";
import { workspace } from "../support/checkout.ts";
import { panelElements } from "../support/panel-elements.ts";

const fixture = fileURLToPath(
  new URL("../support/mcp-server.mjs", import.meta.url),
);
const builder = ".factory/workers/builder/worker.md";

function project(t: TestContext, front: string) {
  const { root, open } = workspace(t);
  const checkout = join(root, "project");
  seed(checkout, { factory: true });
  const path = join(checkout, builder);
  if (front) {
    writeFileSync(
      path,
      readFileSync(path, "utf8").replace("---\n", "---\n" + front),
    );
    git(checkout, "commit", "-qam", "Add an MCP server");
  }
  const store = open(checkout);
  const resolved = resolveFactory(join(checkout, ".factory"));
  importFactory(store, resolved, true);
  return { store, checkout, resolved };
}

const entry = (tools: string) =>
  "secrets: [FIXTURE_TOKEN]\nmcpServers:\n  fix:\n    command: " +
  JSON.stringify(process.execPath) +
  "\n    args: [" +
  JSON.stringify(fixture) +
  "]\n    x-herdr-tools: [" +
  tools +
  "]\n";

test("a server needs approval, its secret and a passing check on this machine", async (t) => {
  const { store, resolved } = project(t, entry("echo, secret"));
  const servers = workerServers(resolved.manifest as never);
  assert.deepEqual(
    servers.map((s) => s.name),
    ["fix"],
  );
  assert.throws(
    () => requireMcp(store, servers),
    /MCP server fix isn't approved/,
  );
  assert.equal(listServers(store)[0]!.label, "Needs approval");
  const approved = await approveServer(store, "fix");
  assert.equal(approved.state, "token");
  assert.throws(() => requireMcp(store, servers), /needs a token/);
  const ready = await setSecret(store, "fix", "FIXTURE_TOKEN", "s3");
  assert.equal(ready.state, "ready");
  assert.deepEqual(ready.secrets, [{ name: "FIXTURE_TOKEN", set: true }]);
  requireMcp(store, servers);
  assert.deepEqual(
    machineReadiness(store).map((r) => [r.name, r.state]),
    [["fix", "ready"]],
  );
  await assert.rejects(
    approveServer(store, "fix", "0".repeat(64)),
    /entry changed/,
  );
  assert.equal(revokeServer(store, "fix").state, "approve");
  const remote = await mcpOperation(store, {
    op: "approve",
    name: "fix",
    digest: servers[0]!.digest,
  });
  assert.deepEqual(
    [remote.name, remote.state, remote.digest],
    ["fix", "ready", servers[0]!.digest],
  );
  await assert.rejects(
    mcpOperation(store, { op: "credential", name: "fix", oauth: {} }),
    /doesn't use a sign-in/,
  );
});

test("the MCP page counts a ready server only for the active configuration", async (t) => {
  const { store, checkout, resolved } = project(t, entry("echo"));
  await approveServer(store, "fix");
  await setSecret(store, "fix", "FIXTURE_TOKEN", "s3");
  const { element, labels } = panelElements(t);
  const { mcpPage } = await import(
    new URL("../../mod/views/mcp.js", import.meta.url).href
  );
  const data = { mcpServers: listServers(store) };
  function render(edits: { path: string; content: string }[]) {
    const draft = visualFactory(store, {
      source: resolved.revision,
      token: null,
      changes: {},
      skills: [],
      edits,
    });
    assert.ok("form" in draft && draft.form);
    labels.length = 0;
    mcpPage({ state: { data }, factoryEdit: draft }, element("body"));
    return labels.join(" ");
  }
  assert.match(render([]), /Ready on 1 of 1/);
  const content = readFileSync(join(checkout, builder), "utf8").replace(
    "x-herdr-tools: [echo]",
    "x-herdr-tools: [echo, secret]",
  );
  assert.match(
    render([{ path: "workers/builder/worker.md", content }]),
    /Ready on 0 of 1.*Not active/,
  );
});

test("a changed entry needs a new approval", async (t) => {
  const { store } = project(t, entry("echo"));
  await approveServer(store, "fix");
  await setSecret(store, "fix", "FIXTURE_TOKEN", "s3");
  assert.equal(listServers(store)[0]!.state, "ready");
  store.db
    .prepare("UPDATE mcp_approvals SET digest=? WHERE server='fix'")
    .run("0".repeat(64));
  const [server] = listServers(store);
  assert.equal(server!.state, "approve");
  assert.equal(server!.detail, "The entry changed since you approved it.");
});

test("approving a changed entry keeps the approval of the entry older runs use", async (t) => {
  const { store, checkout, resolved } = project(t, entry("echo"));
  const [old] = workerServers(resolved.manifest as never);
  await approveServer(store, "fix");
  await setSecret(store, "fix", "FIXTURE_TOKEN", "s3");
  const path = join(checkout, builder);
  writeFileSync(
    path,
    readFileSync(path, "utf8").replace(
      "x-herdr-tools: [echo]",
      "x-herdr-tools: [echo, secret]",
    ),
  );
  git(checkout, "commit", "-qam", "Allow another tool");
  const next = resolveFactory(join(checkout, ".factory"));
  const [changed] = workerServers(next.manifest as never);
  assert.notEqual(changed!.digest, old!.digest);
  assert.throws(() => requireMcp(store, [changed!]), /isn't approved/);
  approve(store, changed!);
  requireMcp(store, [old!]);
  requireMcp(store, [changed!]);
});

test("adding a server writes a standard entry and secret names into worker.md", (t) => {
  const { store, resolved } = project(t, "");
  const result = mcpFactoryEdit(store, {
    source: resolved.revision,
    token: null,
    edits: [],
    worker: "builder",
    name: "railway",
    entry: { command: "railway", args: ["mcp"], "x-herdr-tools": ["list"] },
    secrets: ["RAILWAY_TOKEN"],
  });
  assert.ok("form" in result && result.form, JSON.stringify(result));
  const text = result.edits!.find((e) => e.path.endsWith("builder/worker.md"))!
    .content!;
  assert.match(text, /mcpServers:\n {2}railway:\n {4}command: railway/);
  assert.match(text, /x-herdr-tools:\n\s+- list|x-herdr-tools: \[ ?list ?\]/);
  assert.match(
    text,
    /secrets:\n\s+- RAILWAY_TOKEN|secrets: \[ ?RAILWAY_TOKEN ?\]/,
  );
  const builderForm = result.form!.workers.find((w) => w.name === "builder");
  assert.equal(
    (builderForm as { mcp?: { name: string }[] }).mcp?.[0]?.name,
    "railway",
  );
  const removed = mcpFactoryEdit(store, {
    source: resolved.revision,
    token: null,
    edits: result.edits,
    worker: "builder",
    name: "railway",
    remove: true,
  });
  assert.ok("form" in removed && removed.form);
  assert.doesNotMatch(
    removed.edits!.find((e) => e.path.endsWith("builder/worker.md"))!.content!,
    /railway/,
  );
});

test("a server added for all workers goes into workerDefaults and can be removed everywhere", (t) => {
  const { store, resolved } = project(t, "");
  const draft = { source: resolved.revision, token: null };
  const added = mcpFactoryEdit(store, {
    ...draft,
    edits: [],
    defaults: true,
    name: "docs",
    entry: { url: "https://docs.example/mcp", "x-herdr-tools": ["search"] },
  });
  assert.ok("form" in added && added.form, JSON.stringify(added));
  const root = added.edits!.find((e) => e.path === "factory.yaml")!.content!;
  assert.match(root, /workerDefaults:[\s\S]*mcpServers:\n\s+docs:\n\s+url:/);
  const users = (added.form!.workers as { name: string; mcp?: unknown[] }[])
    .filter((w) => w.mcp?.length)
    .map((w) => w.name)
    .sort();
  assert.deepEqual(users, ["builder", "foreman", "reviewer"]);
  const removed = mcpFactoryEdit(store, {
    ...draft,
    edits: added.edits,
    name: "docs",
    remove: true,
    everywhere: true,
  });
  assert.ok("form" in removed && removed.form, JSON.stringify(removed));
  assert.doesNotMatch(
    removed.edits!.find((e) => e.path === "factory.yaml")!.content!,
    /mcpServers/,
  );
});

test("attaching a server copies the entry and the inherited servers into the worker", (t) => {
  const { store, resolved } = project(t, entry("echo"));
  const draft = { source: resolved.revision, token: null };
  const shared = mcpFactoryEdit(store, {
    ...draft,
    edits: [],
    defaults: true,
    name: "docs",
    entry: { url: "https://docs.example/mcp", "x-herdr-tools": ["search"] },
  });
  assert.ok("form" in shared && shared.form, JSON.stringify(shared));
  const attached = mcpFactoryEdit(store, {
    ...draft,
    edits: shared.edits,
    worker: "reviewer",
    name: "fix",
  });
  assert.ok("form" in attached && attached.form, JSON.stringify(attached));
  const reviewer = attached.edits!.find((e) =>
    e.path.endsWith("reviewer/worker.md"),
  )!.content!;
  assert.match(reviewer, /mcpServers:[\s\S]*docs:[\s\S]*fix:/);
  assert.match(
    reviewer,
    /secrets:\n\s+- FIXTURE_TOKEN|secrets: \[ ?FIXTURE_TOKEN ?\]/,
  );
  const names = (
    attached.form!.workers.find((w) => w.name === "reviewer") as {
      mcp?: { name: string }[];
    }
  ).mcp?.map((m) => m.name);
  assert.deepEqual(names?.sort(), ["docs", "fix"]);
});

test("the panel adds a chosen server inside an open factory draft", async (t) => {
  const { store, resolved } = project(t, "");
  const result = (await mcpPanel(store, {
    command: "mcpAdd",
    version: 1,
    requestId: "add-server",
    projectId: store.projectId,
    source: resolved.revision,
    token: null,
    edits: [],
    workers: ["builder", "reviewer"],
    server: {
      custom: {
        name: "fix",
        command: process.execPath,
        args: [fixture],
      },
    },
    tools: ["echo"],
  })) as { form?: unknown; edits?: { path: string }[] };
  assert.ok(result.form, JSON.stringify(result));
  assert.deepEqual(result.edits!.map((e) => e.path).sort(), [
    "workers/builder/worker.md",
    "workers/reviewer/worker.md",
  ]);
});
