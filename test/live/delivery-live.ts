import { test } from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { setTimeout as delay } from "node:timers/promises";
import { execFileSync, spawn } from "node:child_process";
import { writeFileSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { branchFixture } from "../support/blueprint.ts";
import { seed } from "../../src/delivery/demo.ts";
import { resolveFactory } from "../../src/factory/resolve.ts";
import { importFactory } from "../../src/factory/revisions.ts";
import { Store } from "../../src/storage/store.ts";
import { git } from "../../src/delivery/git.ts";
import { demoProject, demoRun } from "../support/demo-project.ts";

test("real Core delivers the reviewed tree through the CLI", async (t) => {
  const root = realpathSync(
    mkdtempSync(join(tmpdir(), "factory-live-delivery-")),
  );
  let project = join(root, "project");
  const env = { ...process.env, SHEEP_FACTORY_HOME: join(root, "store") };
  const path = join(process.cwd(), "src/cli.ts");
  function cli(...args: string[]) {
    return JSON.parse(
      execFileSync(process.execPath, [path, "delivery", ...args], {
        cwd: project,
        env,
        encoding: "utf8",
        timeout: 60000,
      }),
    );
  }
  const home = env.SHEEP_FACTORY_HOME;
  const { base } = demoProject(home, project);
  const originalProject = project;
  t.after(() => {
    for (project of new Set([originalProject, project])) {
      const history = cli("list").flatMap((row: { runId: string }) =>
        cli("history", row.runId),
      );
      for (const address of new Set<string>(
        history.map((e: { terminal: string }) => e.terminal).filter(Boolean),
      )) {
        const terminal = JSON.parse(
          execFileSync("hc", ["get", "--json", address], { encoding: "utf8" }),
        );
        if (
          terminal.state === "finished" &&
          terminal.cwd.startsWith(env.SHEEP_FACTORY_HOME + "/stage-")
        )
          execFileSync("hc", ["rm", "--json", address]);
      }
    }
    rmSync(root, { recursive: true, force: true });
  });
  demoRun(home, project, "fix");
  const r = cli("resume", "fix");
  assert.equal(r.state, "await_owner");
  assert.equal(r.regression.exit, 1);
  assert.equal(r.check.exit, 0);
  const done = cli("accept", "fix", r.gate.gateId);
  assert.equal(done.state, "accepted");
  assert.equal(
    git(project, "rev-parse", done.branch + "^{tree}"),
    r.candidate.tree,
  );
  assert.equal(git(project, "rev-parse", "HEAD"), base);
  assert.equal(git(project, "status", "--porcelain"), "");
  assert.equal(cli("cleanup", "fix").cleaned, true);
  assert.equal(
    cli("history", "fix").filter(
      (e: { event: string }) => e.event === "dispatch_claimed",
    ).length,
    5,
  );
  t.diagnostic(
    "Base " +
      base +
      " tree " +
      r.candidate.tree +
      " digest " +
      r.gate.candidateDigest,
  );

  writeFileSync(
    join(project, "slow.test.mjs"),
    'import test from "node:test";test("slow",()=>new Promise(resolve=>setTimeout(resolve,12000)));',
  );
  git(project, "add", "slow.test.mjs");
  git(project, "commit", "-qm", "Slow test for cancellation");
  const original = git(project, "rev-parse", "HEAD");
  demoRun(home, project, "interrupt");
  const observer = spawn(
    process.execPath,
    [path, "delivery", "resume", "interrupt"],
    { cwd: project, env },
  );
  const exit = once(observer, "exit");
  let active = false;
  for (let i = 0; i < 50 && observer.exitCode === null; i++) {
    await delay(100);
    if (
      !cli("list").some((row: { runId: string }) => row.runId === "interrupt")
    )
      continue;
    const run = cli("show", "interrupt");
    if (run.job?.stage === "check" && run.job.address) {
      active = true;
      break;
    }
  }
  assert.ok(active, "check terminal was bound");
  assert.ok(observer.kill("SIGKILL"));
  await exit;
  assert.equal(cli("cancel", "interrupt").state, "canceled");
  assert.equal(cli("resume", "interrupt").state, "canceled");
  assert.equal(git(project, "rev-parse", "HEAD"), original);
  assert.equal(git(project, "status", "--porcelain"), "");
  assert.equal(cli("cleanup", "interrupt").cleaned, true);
  const branched = join(root, "branched");
  seed(branched, { factory: true });
  const { factory } = branchFixture(branched);
  const store = new Store(env.SHEEP_FACTORY_HOME, Date.now, branched);
  try {
    importFactory(store, resolveFactory(factory), true);
  } finally {
    store.close();
  }
  project = branched;
  demoRun(home, project, "branches");
  const branch = cli("resume", "branches");
  assert.equal(branch.state, "await_owner", branch.reason);
  const visits = new Map<string, string>(
    branch.visits.map((v: { name: string; session: string }) => [
      v.name,
      v.session,
    ]),
  );
  assert.ok(visits.get("scope") && visits.get("trace"));
  assert.equal(visits.get("scope"), visits.get("plan"));
  assert.equal(visits.get("trace"), visits.get("isolate"));
  assert.notEqual(visits.get("scope"), visits.get("trace"));
  assert.equal(
    branch.routeLog.find((e: { matches?: boolean[] }) => e.matches).to,
    "diagnose",
  );
  assert.equal(
    cli("discard", "branches", branch.gate.gateId, "End of branch fixture")
      .state,
    "discarded",
  );
  assert.equal(cli("cleanup", "branches").cleaned, true);
});
