import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { hash } from "../../src/digest.ts";

test("live Core recovers one terminal after reply loss and observer death", async (t) => {
  const root = mkdtempSync(join(tmpdir(), "factory-live-"));
  const env = { ...process.env, SHEEP_FACTORY_HOME: root };
  const cli = (...args: string[]) =>
    JSON.parse(
      execFileSync(process.execPath, ["src/cli.ts", ...args], {
        env,
        encoding: "utf8",
      }),
    );
  const hc = (...args: string[]) =>
    JSON.parse(execFileSync("hc", args, { encoding: "utf8" }));
  const launched = cli("start", "lost", "--lose-reply");
  assert.equal(launched.reason, "simulated response loss");
  assert.equal(launched.address, undefined);
  const find = () =>
    hc(
      "ls",
      "--json",
      "--all",
      "--label",
      "factory.execution=" + launched.executionId,
    ).terminals;
  const observer = spawn(process.execPath, ["src/cli.ts", "wait", "lost"], {
    env,
  });
  const ownsLease = () =>
    cli("history", "lost").some(
      (event: { type: string }) => event.type === "observer_claimed",
    );
  for (let i = 0; i < 20 && !ownsLease(); i++) await delay(20);
  assert.ok(ownsLease(), "observer obtained its lease before termination");
  const exit = once(observer, "exit");
  assert.ok(observer.kill("SIGKILL"));
  assert.equal((await exit)[1], "SIGKILL");
  const live = find();
  assert.equal(live.length, 1);
  assert.equal(live[0].state, "live");
  const address = live[0].address;
  assert.equal(hc("wait", "--json", "--timeout", "10", address).exit_code, 0);
  const result = cli("recover", "lost");
  assert.equal(result.state, "completed");
  assert.equal(result.address, address);
  assert.deepEqual(cli("start", "lost"), result);
  assert.equal(find().length, 1);
  assert.equal(
    readdirSync(root).filter((x) => x.startsWith("fixture-")).length,
    1,
  );
  assert.equal(
    result.digest,
    hash(readFileSync(join(result.directory, "result.json"))),
  );
  t.diagnostic("Recovered " + address + " SHA-256 " + result.digest);
  hc("rm", "--json", address);
  assert.deepEqual(cli("recover", "lost"), result);
  const history = cli("history", "lost");
  assert.equal(
    history.filter(
      (event: { type: string }) => event.type === "dispatch_claimed",
    ).length,
    1,
  );
  assert.equal(history.at(-1).state, "completed");

  const active = cli("start", "cancel");
  assert.equal(active.state, "pending");
  const canceled = cli("cancel", "cancel");
  assert.equal(canceled.state, "canceled");
  assert.deepEqual(cli("recover", "cancel"), canceled);
  assert.equal(hc("get", "--json", active.address).state, "finished");
  hc("rm", "--json", active.address);
  const submit = () =>
    JSON.parse(
      execFileSync(process.execPath, ["src/cli.ts", "json"], {
        env,
        encoding: "utf8",
        input: JSON.stringify({
          version: 1,
          command: "create",
          requestId: "queue",
          runId: "background",
          expectedVersion: 0,
        }),
      }),
    );
  const receipt = submit();
  assert.equal(receipt.ok, true);
  assert.equal(receipt.result.state, "pending");
  for (let i = 0; i < 50 && cli("show", "background").state === "pending"; i++)
    await delay(200);
  const completed = cli("show", "background");
  assert.equal(completed.state, "completed");
  assert.deepEqual(submit(), receipt);
  const matches = hc(
    "ls",
    "--json",
    "--all",
    "--label",
    "factory.execution=" + completed.executionId,
  ).terminals;
  assert.equal(matches.length, 1);
  assert.equal(matches[0].address, completed.address);
  hc("rm", "--json", completed.address);
  rmSync(root, { recursive: true });
});

test("Codex probe checks Core credentials without exposing a key or starting a model", (t) => {
  const health = JSON.parse(
    execFileSync(process.execPath, ["src/cli.ts", "delivery", "probe"], {
      encoding: "utf8",
    }),
  );
  t.diagnostic(JSON.stringify(health));
  assert.equal(health.supported, true);
  if (health.codex)
    assert.ok(["configured", "missing"].includes(health.workerCredential));
});
