import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { spawnSync } from "node:child_process";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, resolve } from "node:path";
import { test, type TestContext } from "node:test";
import { fixtureCatalog } from "../support/catalog.ts";
import { workspace } from "../support/checkout.ts";
import { localCore } from "../support/core.ts";
import { seed } from "../../src/delivery/demo.ts";
import { load } from "../../src/delivery/records.ts";
import {
  compatibility,
  inspectFactory,
  resolveFactory,
} from "../../src/factory/resolve.ts";
import { importFactory } from "../../src/factory/revisions.ts";
import {
  eventAccess,
  eventHistory,
  eventTriggers,
  intakeState,
} from "../../src/machine/events.ts";
import { verifyGithub } from "../../src/machine/github.ts";
import {
  parseDelivery,
  receiveWebhook,
  webhookRows,
} from "../../src/machine/webhooks.ts";
import { forgetSecret, saveSecret } from "../../src/machine/webhook-secrets.ts";
import { backup, restore } from "../../src/storage/database.ts";

const resolvedCli = resolve("src/cli.ts");
const relay = resolve("examples/webhook-relay");
const secret = "synthetic-webhook-secret";
const sourceYaml =
  "authMode: signature\nsignatureScheme: github\nsecretName: GITHUB\n";
const pull = {
  action: "opened",
  number: 7,
  pull_request: {
    number: 7,
    title: "private title",
    user: { login: "octocat" },
    base: { ref: "main" },
    head: { ref: "fix" },
    draft: false,
    merged: false,
  },
  repository: { full_name: "example/reminders" },
  sender: { login: "octocat" },
};

function signed(
  payload: object,
  { event = "pull_request", id = "guid-1", key = secret, headers = {} } = {},
) {
  const body = Buffer.from(JSON.stringify(payload));
  return {
    body,
    headers: {
      "content-type": "application/json",
      "x-github-event": event,
      "x-github-delivery": id,
      "x-hub-signature-256":
        "sha256=" + createHmac("sha256", key).update(body).digest("hex"),
      ...headers,
    } as Record<string, string>,
  };
}

function fixture(t: TestContext, source = sourceYaml) {
  const { root, open } = workspace(t);
  const project = join(root, "project"),
    factory = join(project, ".factory");
  seed(project, { factory: true });
  function put(path: string, text: string) {
    mkdirSync(dirname(join(factory, path)), { recursive: true });
    writeFileSync(join(factory, path), text);
  }
  put("webhooks/github.yaml", source);
  put(
    "automations/triage/automation.md",
    "---\ntriggers:\n  - provider: github\n    event: pull_request_opened\n    filter: {base: main, draft: false}\n---\nReview the pull request.\n",
  );
  const prior = process.env.SHEEP_FACTORY_CODEX;
  t.after(() => {
    if (prior === undefined) delete process.env.SHEEP_FACTORY_CODEX;
    else process.env.SHEEP_FACTORY_CODEX = prior;
  });
  process.env.SHEEP_FACTORY_CODEX = fixtureCatalog(root);
  const activate = () => {
    const store = open(project);
    importFactory(store, resolveFactory(factory), true);
    return store;
  };
  const core = {
    ...localCore().core,
    codexCredential: () => "configured" as const,
  };
  return { root, project, factory, put, open, activate, core };
}

test("GitHub's published signature verifies and altered input does not", () => {
  const headers = {
    "content-type": "application/json",
    "x-hub-signature-256":
      "sha256=757107ea0eb2509fc211221cce984b8a37570b6d7586c22c46f4379c8b043e17",
    "x-github-delivery": "guid",
  };
  const key = Buffer.from("It's a Secret to Everybody");
  const verify = (body: string, changed = {}) =>
    verifyGithub(
      { headers: { ...headers, ...changed }, body: Buffer.from(body) },
      key,
    );
  assert.throws(() => verify("Hello, World!"), /not a JSON object/);
  assert.throws(() => verify("Hello, World"), /authentication failed/);
  for (const signature of ["", "sha1=abc", "sha256=00", "757107ea"])
    assert.throws(
      () => verify("Hello, World!", { "x-hub-signature-256": signature }),
      /authentication failed/,
    );
});

test("a signed body decides the event and only listed fields are kept", () => {
  const verify = (payload: object, options = {}) =>
    verifyGithub(signed(payload, options), Buffer.from(secret));
  const result = verify(pull);
  assert.ok("payload" in result);
  assert.equal(result.event, "pull_request_opened");
  assert.deepEqual(result.payload, {
    repository: "example/reminders",
    sender: "octocat",
    action: "opened",
    number: 7,
    author: "octocat",
    base: "main",
    head: "fix",
    draft: false,
    merged: false,
  });
  assert.throws(() => verify(pull, { event: "issues" }), /does not match/);
  assert.throws(() => verify(pull, { event: "ping" }), /does not match/);
  assert.throws(() => verify(pull, { event: "star" }), /does not match/);
  assert.throws(() => verify(pull, { id: "" }), /delivery ID/);
  assert.throws(
    () =>
      verify(pull, {
        headers: { "content-type": "application/x-www-form-urlencoded" },
      }),
    /application\/json/,
  );
  const push = verify(
    { ref: "refs/heads/main", before: "a", after: "b", sender: { login: "x" } },
    { event: "push" },
  );
  assert.ok("payload" in push);
  assert.deepEqual(push.payload, {
    sender: "x",
    ref: "refs/heads/main",
    branch: "main",
  });
  assert.ok(!("event" in verify({ zen: "Hi", hook_id: 1 }, { event: "ping" })));
  assert.ok(!("event" in verify({ action: "created" }, { event: "star" })));
});

test("a request envelope must carry exact bytes and unambiguous headers", () => {
  const parse = (value: unknown) =>
    parseDelivery(Buffer.from(JSON.stringify(value)));
  const body = Buffer.from([0, 255, 10]).toString("base64");
  assert.deepEqual(
    [...parse({ headers: { "X-A": "1" }, body }).body],
    [0, 255, 10],
  );
  assert.equal(parse({ headers: { "X-A": "1" }, body }).headers["x-a"], "1");
  for (const bad of [
    null,
    { headers: {}, body: "***" },
    { headers: { A: "1", a: "2" }, body },
    { headers: { A: 1 }, body },
    { body },
  ])
    assert.throws(() => parse(bad), /exact request body/);
  assert.throws(
    () =>
      parse({ headers: {}, body: Buffer.alloc(1048577).toString("base64") }),
    /1 MiB/,
  );
});

test("a webhook source accepts GitHub signatures and rejects other modes", (t) => {
  const { factory, put } = fixture(t);
  const check = () => compatibility(inspectFactory(factory).manifest);
  assert.deepEqual(check(), { valid: true, executable: true, diagnostics: [] });
  put("webhooks/github.yaml", "secretName: GITHUB\n");
  assert.equal(check().executable, false);
  put(
    "webhooks/github.yaml",
    "authMode: signature\nsignatureScheme: stripe\nsecretName: GITHUB\n",
  );
  assert.match(
    check().diagnostics.find((d) => d.severity === "error")!.message,
    /Only GitHub signatures/,
  );
  put("webhooks/github.yaml", sourceYaml + "deliveryIdHeader: Cookie\n");
  assert.equal(check().diagnostics[0]?.field, "/deliveryIdHeader");
  put("webhooks/github.yaml", sourceYaml);
  put(
    "automations/triage/automation.md",
    "---\ntriggers:\n  - {provider: github, event: issue_created}\n  - {provider: github, event: push, filter: {title: x}}\n---\nReview.\n",
  );
  assert.deepEqual(
    check().diagnostics.map((d) => [d.code, d.field]),
    [
      ["warning", "/triggers/0/event"],
      ["warning", "/triggers/1/event"],
    ],
  );
});

test("a signed delivery starts one authorized run and replays start nothing", (t) => {
  const { activate, core, open, project } = fixture(t);
  const store = activate();
  const dispatched: string[] = [];
  const receive = (delivery = signed(pull), dryRun = false, s = store) =>
    receiveWebhook(s, core, "github", delivery, dryRun, (_, run) => {
      dispatched.push(run);
    });
  const count = (table: string) =>
    Number(store.db.prepare("SELECT count(*) AS n FROM " + table).get()!.n);
  assert.throws(() => receive(), /Save the secret GITHUB/);
  saveSecret(store, "GITHUB", Buffer.from(secret));
  const [trigger] = eventTriggers(store);
  assert.ok(trigger);
  assert.deepEqual(trigger.spec.sources, ["github"]);

  assert.throws(
    () => receive(signed(pull, { key: "another-secret-value" })),
    /authentication failed/,
  );
  const ping = receive(signed({ zen: "Hi", hook_id: 1 }, { event: "ping" }));
  assert.ok("ignored" in ping);
  const preview = receive(signed(pull), true);
  assert.ok("results" in preview);
  assert.equal(preview.results.length, 1);
  assert.equal(count("event_intake") + count("webhook_receipts"), 0);

  const early = receive(signed({ ...pull, number: 6 }, { id: "guid-0" }));
  assert.ok("results" in early);
  assert.equal((early.results[0] as { status: string }).status, "rejected");
  eventAccess(store, trigger.id, "authorize", trigger.review);

  const first = receive();
  assert.ok("results" in first);
  assert.equal((first.results[0] as { status: string }).status, "dispatched");
  const runId = dispatched[0]!;
  assert.equal(load(store, runId).task.task, "Review the pull request.");

  const later = open(project);
  for (const delivery of [
    signed(pull),
    signed(pull, { id: "guid-replayed" }),
  ]) {
    const again = receive(delivery, false, later);
    assert.ok("duplicate" in again && again.duplicate);
  }
  assert.equal(new Set(dispatched).size, 1);
  assert.equal(count("deliveries"), 1);
  assert.equal(eventHistory(store, trigger.id)[0]?.status, "duplicate");
  assert.throws(
    () => receive(signed({ ...pull, number: 8 })),
    /already used for a different body/,
  );
  assert.throws(
    () => receive(signed(pull, { event: "push" })),
    /does not match/,
  );
  const other = receive(
    signed(
      { ...pull, pull_request: { ...pull.pull_request, base: { ref: "dev" } } },
      { id: "guid-2" },
    ),
  );
  assert.ok("results" in other);
  assert.equal(other.results.length, 0);
  const saved = JSON.stringify([
    webhookRows(store),
    eventHistory(store, trigger.id),
    store.db.prepare("SELECT * FROM event_intake").all(),
  ]);
  assert.ok(!saved.includes(secret) && !saved.includes("private title"));
});

test("a pause during intake and a disabled source stop delivery", (t) => {
  const { activate, core, put, factory } = fixture(t);
  const store = activate();
  saveSecret(store, "GITHUB", Buffer.from(secret));
  const [trigger] = eventTriggers(store);
  eventAccess(store, trigger!.id, "authorize", trigger!.review);
  const before = intakeState(store);
  eventAccess(store, trigger!.id, "pause", trigger!.review);
  eventAccess(store, trigger!.id, "authorize", trigger!.review);
  const stale = receiveWebhook(
    store,
    core,
    "github",
    signed(pull),
    false,
    () => assert.fail("stale access"),
    before,
  );
  assert.ok("results" in stale);
  assert.equal((stale.results[0] as { status: string }).status, "rejected");

  put("webhooks/github.yaml", sourceYaml + "enabled: false\n");
  const next = importFactory(store, resolveFactory(factory));
  store.db
    .prepare(
      "UPDATE factory_bindings SET revision=?,generation=generation+1 WHERE project_id=?",
    )
    .run(next.revision, store.projectId);
  assert.match(eventTriggers(store)[0]!.issue!, /Enable a GitHub webhook/);
  assert.throws(
    () => receiveWebhook(store, core, "github", signed(pull, { id: "x" })),
    /disabled/,
  );
});

test("secrets stay private to one project and out of backups", (t) => {
  const { activate, core, root } = fixture(t);
  const store = activate();
  const cli = (input: string, ...args: string[]) =>
    spawnSync(process.execPath, [resolvedCli, "webhook", ...args], {
      cwd: store.projectRoot,
      env: { ...process.env, SHEEP_FACTORY_HOME: store.root },
      encoding: "utf8",
      input,
    });
  assert.equal(cli("short", "secret", "GITHUB").status, 1);
  const saved = cli(secret + "\n", "secret", "GITHUB");
  assert.equal(saved.status, 0, saved.stderr);
  assert.ok(!(saved.stdout + saved.stderr).includes(secret));
  const folder = join(store.root, "secrets"),
    file = join(folder, readdirSync(folder)[0]!);
  assert.equal(readdirSync(folder).length, 1);
  assert.equal(readFileSync(file, "utf8"), secret);
  assert.equal(statSync(file).mode & 0o777, 0o600);
  assert.equal(statSync(folder).mode & 0o777, 0o700);

  const { headers, body } = signed(pull);
  const received = cli(
    JSON.stringify({ headers, body: body.toString("base64") }),
    "receive",
    "github",
    "--dry-run",
  );
  assert.equal(received.status, 0, received.stderr);
  assert.equal(JSON.parse(received.stdout).event, "pull_request_opened");
  assert.ok(!received.stdout.includes("private title"));

  const copy = join(root, "backup"),
    restored = join(root, "restored");
  backup(store.db, store.root, copy);
  restore(copy, restored);
  assert.ok(!existsSync(join(copy, "secrets")));
  assert.ok(!existsSync(join(restored, "secrets")));

  chmodSync(file, 0o644);
  assert.throws(
    () => receiveWebhook(store, core, "github", signed(pull)),
    /readable only by you/,
  );
  forgetSecret(store, "GITHUB");
  assert.equal(webhookRows(store)[0]?.secret, false);
});

test("the example relay removes, sets aside or keeps each request by exit status", (t) => {
  const { activate, root } = fixture(t);
  const store = activate();
  const inbox = join(root, "inbox");
  const run = (script: string, input: string, ...args: string[]) =>
    spawnSync(process.execPath, [script, ...args], {
      cwd: store.projectRoot,
      env: { ...process.env, SHEEP_FACTORY_HOME: store.root },
      encoding: "utf8",
      input,
    });
  const sample = (base: string) =>
    run(
      join(relay, "sample.mjs"),
      secret + "\n",
      "--inbox",
      inbox,
      "--base",
      base,
    );
  const deliver = () =>
    run(join(relay, "deliver.mjs"), "", "--inbox", inbox, "--once");
  const waiting = () => readdirSync(inbox).filter((f) => f.endsWith(".json"));
  const receive = (input: string) =>
    run(resolvedCli, input, "webhook", "receive", "github").status;

  assert.equal(sample("dev").status, 0);
  const request = readFileSync(join(inbox, waiting()[0]!), "utf8");
  assert.equal(receive(request), 75);
  const kept = deliver();
  assert.equal(kept.status, 1);
  assert.match(kept.stdout, /Will retry/);
  assert.equal(waiting().length, 1);

  saveSecret(store, "GITHUB", Buffer.from(secret));
  const delivered = deliver();
  assert.equal(delivered.status, 0, delivered.stdout + delivered.stderr);
  assert.match(delivered.stdout, /Delivered/);
  assert.equal(waiting().length, 0);
  assert.equal(receive(request), 0);

  assert.equal(sample("main").status, 0);
  writeFileSync(join(inbox, "0-partial.json"), request.slice(0, 40));
  const refused = deliver();
  assert.equal(refused.stdout.match(/Refused/g)?.length, 2);
  assert.equal(waiting().length, 0);
  assert.equal(readdirSync(join(inbox, "refused")).length, 2);
  assert.ok(!(refused.stdout + refused.stderr).includes(secret));

  const altered = JSON.parse(request);
  altered.headers["X-Hub-Signature-256"] = "sha256=" + "0".repeat(64);
  assert.equal(receive(JSON.stringify(altered)), 65);
  assert.equal(receive("x".repeat(1600000)), 65);
  assert.equal(
    run(resolvedCli, request, "webhook", "receive", "missing").status,
    75,
  );
  const elsewhere = spawnSync(
    process.execPath,
    [resolvedCli, "webhook", "receive", "github"],
    {
      cwd: root,
      env: { ...process.env, SHEEP_FACTORY_HOME: store.root },
      input: request,
    },
  );
  assert.equal(elsewhere.status, 75);
});
