// Explicit opt-in integration test. Calls the configured provider and can incur charges.
import test from "node:test";
import assert from "node:assert/strict";
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { Store } from "../../src/storage/store.ts";
import { herdrCore } from "../../src/runtime/core.ts";
import { deliveryCommand } from "../../src/delivery/cli.ts";
import { requireCodex } from "../../src/delivery/codex.ts";
import { branchFixture } from "../support/blueprint.ts";
import { seed, demoTask } from "../../src/delivery/demo.ts";
import { create, drive, decide, clean } from "../../src/delivery/engine.ts";
import { resolveFactory } from "../../src/factory/resolve.ts";
import { importFactory } from "../../src/factory/revisions.ts";

test("live Codex scope, patch, review and scoring on disposable reminders", async (t) => {
  const home =
    process.env.SHEEP_FACTORY_HOME ||
    join(homedir(), ".local/state/sheep-factory/fixtures");
  const core = herdrCore();
  const probe = deliveryCommand(home, core, ["probe"]);
  t.diagnostic(JSON.stringify(probe));
  assert.ok("supported" in probe && probe.supported);
  assert.ok(
    probe.factoryLogin === "signed-in" ||
      probe.workerCredential === "configured",
  );
  const dir = mkdtempSync("/private/tmp/hf-model-");
  const repo = join(dir, "reminders");
  seed(repo);
  const source = join(repo, ".factory");
  cpSync("examples/reminders", source, { recursive: true });
  const branches = process.env.SHEEP_FACTORY_LIVE_BLUEPRINT === "1";
  if (branches) branchFixture(repo);
  const model = "gpt-6.2-sol";
  const config = join(source, "factory.yaml");
  writeFileSync(config, readFileSync(config, "utf8").replace("gpt-5", model));
  const path = join(source, "scorers/delivery/scorer.md");
  writeFileSync(
    path,
    readFileSync(path, "utf8").replace("herdr-checks-v1", model),
  );
  process.chdir(repo);
  const store = new Store(home);
  const runId = randomUUID();
  t.diagnostic(repo + " " + runId);
  t.after(() => store.close());
  process.env.SHEEP_FACTORY_MODEL_SCORES = "1";
  importFactory(store, resolveFactory(source), true);
  create(
    store,
    runId,
    {
      ...demoTask,
      seconds: 90,
      acceptance:
        "Saving the same request.id twice creates one reminder and returns the first saved object. Different IDs remain separate.",
    },
    requireCodex(store, core),
  );
  const r = drive(store, core, runId);
  assert.ok(r.gate, [r.state, r.stage, r.reason].join(" "));
  const done = decide(
    store,
    runId,
    r.gate,
    "discard",
    "End of synthetic provider verification",
    r.version,
    undefined,
    "other",
  );
  assert.equal(done.state, "discarded");
  const deadline = Date.now() + 65000;
  const query = store.db.prepare(
    "SELECT json_extract(payload,'$.status') AS status FROM quality_events WHERE project_id=? AND run_id=? AND kind='task'",
  );
  let score;
  while (Date.now() < deadline && !(score = query.get(store.projectId, runId)))
    await delay(500);
  t.diagnostic("Scoring " + score?.status);
  clean(store, runId);
  assert.equal(score?.status, "scored");
  assert.equal(r.regression?.exit, 1);
  assert.equal(r.check?.exit, 0);
  assert.ok(r.review);
  if (branches) {
    const session = (name: string) =>
      r.visits?.find((v) => v.name === name)?.session;
    assert.ok(session("scope") && session("trace"));
    assert.equal(session("scope"), session("plan"));
    assert.equal(session("trace"), session("isolate"));
    assert.notEqual(session("scope"), session("trace"));
    assert.equal(r.routeLog?.find((e) => e.from === "plan")?.to, "diagnose");
  }
});
