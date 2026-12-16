// Opt-in only. Use an owner-controlled Mac with a verified host key.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import { randomUUID } from "node:crypto";
import { hostname, tmpdir } from "node:os";
import { join } from "node:path";
import { existsSync, readFileSync, mkdtempSync, rmSync } from "node:fs";
import { setTimeout as delay } from "node:timers/promises";
import { Store } from "../../src/storage/store.ts";
import { herdrCore, localAddress } from "../../src/runtime/core.ts";
import { remote, ssh } from "../../src/machine/remote.ts";
import { demoTask } from "../../src/delivery/demo.ts";

const alias =
  process.env.HERDR_FACTORY_LIVE_SSH ??
  (existsSync(".remote-live-host")
    ? readFileSync(".remote-live-host", "utf8").trim()
    : "");
const flags = [
  "-oBatchMode=yes",
  "-oStrictHostKeyChecking=yes",
  "-oForwardAgent=no",
  "-oClearAllForwardings=yes",
  "-oConnectTimeout=8",
  "-oControlPath=none",
];

async function observe(host: string, address: string) {
  assert.ok(localAddress(address));
  const proc = spawn(
    "/usr/bin/ssh",
    [
      "-tt",
      ...flags,
      "--",
      host,
      'export PATH="$HOME/.local/bin:/opt/homebrew/bin:/usr/local/bin:$PATH" TERM=xterm-256color; stty rows 30 cols 100 && exec hc attach --observe ' +
        address,
    ],
    { stdio: "pipe" },
  );
  const closed = once(proc, "close");
  let output = "",
    error = "";
  proc.stdout.on("data", (bytes) => (output += bytes));
  proc.stderr.on("data", (bytes) => (error += bytes));
  try {
    const deadline = Date.now() + 5000;
    while (
      !output.includes("\x1b") &&
      proc.exitCode === null &&
      Date.now() < deadline
    )
      await delay(100);
    assert.ok(
      output.includes("\x1b"),
      "Observer did not render: " + (error + output).slice(0, 180),
    );
    assert.equal(proc.exitCode, null);
  } finally {
    proc.kill("SIGTERM");
    await closed;
  }
}

test(
  "two-machine SSH bridge reconnects to a single live delivery",
  { skip: !alias },
  async (t) => {
    assert.ok(alias && /^[a-zA-Z0-9][a-zA-Z0-9_.-]*$/.test(alias));
    function command(cmd: string, input?: Buffer | string) {
      return execFileSync("/usr/bin/ssh", ["-T", ...flags, "--", alias, cmd], {
        encoding: "utf8",
        input,
        timeout: 45000,
        stdio: ["pipe", "pipe", "pipe"],
      }).trim();
    }
    const machine = command("hostname");
    assert.notEqual(machine, hostname());
    assert.equal(command("uname -s"), "Darwin");
    const environment =
      'export PATH="$HOME/.local/bin:/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin"';
    const versions = command(
      environment +
        "; set -e; node -v; hc --version; /usr/bin/git --version; test -x /usr/bin/sandbox-exec",
    );
    t.diagnostic(
      "Distinct macOS destination · " + versions.replaceAll("\n", " · "),
    );
    const dir = command("umask 077; mktemp -d /private/tmp/hf-remote-XXXXXXXX");
    assert.match(dir, /^\/private\/tmp\/hf-remote-[A-Za-z0-9]{8}$/);
    const client = mkdtempSync(join(tmpdir(), "hf-ssh-client-"));
    const store = new Store(client);
    const runId = randomUUID();
    const base =
      environment +
      "; set -eu; export HERDR_FACTORY_HOME=" +
      dir +
      "/store; cd " +
      dir;
    const cli = "node " + dir + "/src/cli.ts";
    const work = base + "; cd reminders; ";
    const bridge = dir + "/herdr-factory-bridge";
    t.after(() => {
      store.close();
      rmSync(client, { recursive: true, force: true });
      // Only remove terminals belonging to this test, and never erase live evidence.
      command(
        base +
          `; if test -d reminders && test -d store; then
 cd reminders
 ${cli} remote grant off >/dev/null
 node --input-type=module <<'CLEANUP'
import {execFileSync} from 'node:child_process';
const hc=(...args)=>JSON.parse(execFileSync("hc",args,{encoding:"utf8"}));
const list=hc("ls","--all","--json","--label","factory.run=${runId}").terminals;
for(const row of list){
 const terminal=hc("get","--json",row.address);
 if(!terminal.cwd.startsWith("${dir}/store/stage-"))throw Error("Unexpected terminal");
 if(terminal.state!=="finished")throw Error("Retaining the active test checkout");
 execFileSync("hc",["rm","--json",row.address]);
}
CLEANUP
 fi
 cd /private/tmp
 rm -rf -- ${dir}`,
      );
    });
    const archive = execFileSync(
      "/usr/bin/tar",
      [
        "-czf",
        "-",
        "src",
        "examples/reminders",
        "package.json",
        "vendor/open-factory",
        ...[
          "ajv",
          "yaml",
          "json-schema-traverse",
          "fast-deep-equal",
          "fast-uri",
          "require-from-string",
        ].map((pkg) => "node_modules/" + pkg),
      ],
      {
        env: { ...process.env, COPYFILE_DISABLE: "1" },
        maxBuffer: 8 * 1024 * 1024,
      },
    );
    command(base + "; umask 077; tar -xzf -", archive);
    command(
      base +
        `; ${cli} delivery demo reminders >/dev/null; cd reminders
 cat > observe.test.mjs <<'JS'
import test from "node:test";
test("leave time for the remote observer",()=>new Promise(done=>setTimeout(done,16000)));
JS
 /usr/bin/git -c core.hooksPath=/dev/null add observe.test.mjs
 /usr/bin/git -c core.hooksPath=/dev/null -c user.name=Factory -c user.email=test@localhost -c commit.gpgSign=false commit -qm "Hold the observation window"`,
    );
    // Disconnect only this test connection. The destination still commits the
    // request and dispatches through its normal coordinator.
    command(
      base + "; cat >herdr-factory-bridge; chmod 700 herdr-factory-bridge",
      `#!/bin/sh
${work}
if test -f ../disconnect; then exit 255; fi
if test -f ../lose-reply; then
 rm ../lose-reply
 ${cli} remote serve >/dev/null
 exit 255
fi
exec ${cli} remote serve
`,
    );
    const core = herdrCore();
    const invoke = (args: string[], request?: object) =>
      remote(
        store,
        core,
        args,
        (target, message) => ssh(target, message, bridge),
        () => request,
      );
    function enroll(access: "read" | "start") {
      const grant = JSON.parse(command(work + cli + " remote grant " + access));
      assert.equal(grant.machine, machine);
      const result = invoke([
        "enroll",
        "lab",
        alias,
        grant.projectId,
        grant.identity,
      ]);
      assert.equal(result.machine, machine);
      return result;
    }
    const status = () => invoke(["status", "lab"]);
    const read = enroll("read");
    assert.deepEqual(read.capabilities, ["status"]);
    assert.throws(() => invoke(["start", "lab"], {}), /read-only/);
    invoke(["remove", "lab"]);
    const info = enroll("start");
    t.diagnostic("Disposable reminders revision " + info.revision);
    const request = {
      command: "start",
      requestId: randomUUID(),
      runId,
      version: 1,
      projectId: info.projectId,
      base: info.base,
      revision: info.revision,
      expectedVersion: 0,
      adapter: "demo",
      taskType: "Bug fix",
      task: demoTask,
    };
    command(base + "; touch lose-reply");
    const start = () => invoke(["start", "lab"], request);
    assert.throws(start, /Unknown delivery/);
    const replay = start();
    assert.equal(replay.receipt.runId, runId);
    assert.equal(replay.runs.length, 1);
    assert.equal(replay.runs[0].runId, runId);
    const getTerminal = (address: string) => {
      assert.ok(localAddress(address));
      const meta = JSON.parse(command(work + "hc get --json " + address));
      assert.equal(meta.labels["factory.run"], runId);
      assert.ok(meta.cwd.startsWith(dir + "/store/stage-"));
      return meta;
    };
    async function waitFor(check: boolean) {
      const deadline = Date.now() + 50000;
      while (Date.now() < deadline) {
        const snap = status();
        assert.equal(snap.stale, false);
        assert.equal(snap.runs.length, 1);
        const run = snap.runs[0];
        assert.equal(run.runId, runId);
        if (!check && run.state === "await_owner") return run;
        assert.equal(run.state, "running");
        if (check && run.terminal) {
          const term = getTerminal(run.terminal);
          if (term.state === "live" && term.labels["factory.stage"] === "check")
            return run;
        }
        await delay(180);
      }
      throw Error("No remote " + (check ? "check terminal" : "owner gate"));
    }
    const running = await waitFor(true);
    const execution = getTerminal(running.terminal).labels["factory.execution"];
    assert.ok(execution);
    await observe(alias, running.terminal);
    const resumed = status().runs[0];
    assert.equal(resumed.terminal, running.terminal);
    assert.equal(
      getTerminal(resumed.terminal).labels["factory.execution"],
      execution,
    );
    await observe(alias, resumed.terminal);
    t.diagnostic(
      "Observed the same remote check twice across independent SSH sessions.",
    );
    const gate = await waitFor(false);
    command(base + "; touch disconnect");
    const offline = status();
    assert.equal(offline.stale, true);
    assert.deepEqual(offline.capabilities, []);
    assert.deepEqual(offline.runs, [gate]);
    command(base + "; rm disconnect");
    assert.deepEqual(status().runs, [gate]);
    for (const table of [
      "deliveries",
      "receipts",
      "factory_files",
      "delivery_evidence",
    ])
      assert.equal(
        store.db.prepare("SELECT count(*) n FROM " + table).get()?.n,
        0,
      );
    command(work + cli + " remote grant off >/dev/null");
    assert.throws(status, /refused/);
    invoke(["remove", "lab"]);
    const summary = JSON.parse(
      command(
        work +
          `node --input-type=module <<'VERIFY'
import {Store} from "../src/storage/store.ts";
import {load,history} from "../src/delivery/records.ts";
const db=new Store(process.env.HERDR_FACTORY_HOME);
const r=load(db,"${runId}");
const claims=history(db,r.runId).filter(e=>e.event==="dispatch_claimed");
console.log(JSON.stringify({state:r.state,version:r.version,stages:claims.map(e=>e.stage),deliveries:db.db.prepare("SELECT count(*) n FROM deliveries").get().n,regression:r.regression?.exit,checks:r.check?.exit}));
db.close();
VERIFY`,
      ),
    );
    assert.equal(summary.deliveries, 1);
    assert.equal(summary.state, "await_owner");
    assert.equal(summary.version, gate.version);
    assert.equal(summary.regression, 1);
    assert.equal(summary.checks, 0);
    assert.deepEqual(summary.stages, [
      "scope",
      "build",
      "regression",
      "check",
      "review",
    ]);
    t.diagnostic(JSON.stringify(summary));
  },
);
