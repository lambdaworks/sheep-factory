import { test } from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { setTimeout as delay } from "node:timers/promises";
import { execFileSync, spawn } from "node:child_process";
import { writeFileSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { git } from "../../src/delivery/git.ts";

test("real Core delivers the reviewed tree through the CLI", async (t) => {
  const root = realpathSync(
    mkdtempSync(join(tmpdir(), "factory-live-delivery-")),
  );
  const project = join(root, "project");
  const env = { ...process.env, HERDR_FACTORY_HOME: join(root, "store") };
  const path = join(process.cwd(), "src/cli.ts");
  function cli(...args: string[]) {
    return JSON.parse(
      execFileSync(process.execPath, [path, "delivery", ...args], {
        cwd: args[0] === "demo" ? root : project,
        env,
        encoding: "utf8",
        timeout: 60000,
      }),
    );
  }
  const { base } = cli("demo", project);
  t.after(() => {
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
        terminal.cwd.startsWith(env.HERDR_FACTORY_HOME + "/stage-")
      )
        execFileSync("hc", ["rm", "--json", address]);
    }
    rmSync(root, { recursive: true, force: true });
  });
  const r = cli("start", "fix", "--demo");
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
  const observer = spawn(
    process.execPath,
    [path, "delivery", "start", "interrupt", "--demo"],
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
});
