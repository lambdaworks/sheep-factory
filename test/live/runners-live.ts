import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { test } from "node:test";
import { demoTask, seed } from "../../src/delivery/demo.ts";
import { git } from "../../src/delivery/git.ts";
import { importFactory } from "../../src/factory/revisions.ts";
import { resolveFactory } from "../../src/factory/resolve.ts";
import { herdrMachines } from "../../src/machine/herdr-machines.ts";
import {
  destinations,
  remote,
  ssh,
  type Transport,
} from "../../src/machine/remote.ts";
import {
  cancelQueuedRunner,
  configureRunner,
  queueRunner,
  refreshRunners,
  runnerAction,
  runnerQueue,
} from "../../src/machine/runner-queue.ts";
import { herdrCore } from "../../src/runtime/core.ts";
import { Store } from "../../src/storage/store.ts";

const aliases = (process.env.SHEEP_FACTORY_LIVE_RUNNERS ?? "")
  .split(",")
  .filter(Boolean);
const userConfig =
  process.env.SHEEP_FACTORY_LIVE_SSH_CONFIG ?? join(homedir(), ".ssh/config");
const flags = [
  "-oBatchMode=yes",
  "-oStrictHostKeyChecking=yes",
  "-oForwardAgent=no",
  "-oConnectTimeout=8",
  "-oControlPath=none",
];
const path =
  'export PATH="$HOME/.local/bin:/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin"';

type Host = {
  alias: string;
  bridge: string;
  platform: string;
  dir: string;
  checkout: string;
  herdrId: string;
  projectId: string;
  identity: string;
  admin: (cmd: string, input?: Buffer | string) => string;
};

const probeWorker = (dir: string, socket: string, model: boolean) => `
import { isolated, scratch } from "${dir}/src/delivery/isolation.ts";
import { rmSync, realpathSync } from "node:fs";
const cwd = scratch();
const code = \`
const fs=require("node:fs"),net=require("node:net"),cp=require("node:child_process");
const out={};
const attempt=(name,run)=>{try{run();out[name]="allowed"}catch{out[name]="blocked"}};
attempt("keys",()=>fs.readFileSync(${JSON.stringify("HOME")}+"/.ssh/authorized_keys"));
attempt("store",()=>fs.readFileSync("${dir}/store/factory.sqlite"));
attempt("checkout",()=>fs.readdirSync("${dir}/source"));
attempt("write",()=>fs.writeFileSync("${dir}/store/forged","x"));
attempt("spawn",()=>cp.execFileSync(process.execPath,["-v"]));
const reach=(name,options)=>new Promise(done=>{
  let socket;
  const end=value=>{out[name]=value;socket?.destroy();done()};
  try{socket=net.connect(options)}catch{return end("blocked")}
  socket.on("connect",()=>end("allowed"));
  socket.on("error",()=>end("blocked"));
  setTimeout(()=>end("blocked"),2500);
});
(async()=>{
  await reach("coreSocket",{path:"${socket}"});
  await reach("localSsh",{host:"127.0.0.1",port:22});
  await reach("http",{host:"1.1.1.1",port:80});
  await reach("https",{host:"1.1.1.1",port:443});
  console.log(JSON.stringify(out));
  process.exit(0);
})();\`.replaceAll("HOME", process.env.HOME);
try {
  const result = ${
    model
      ? 'isolated(cwd, ["-e", code], "", realpathSync(process.execPath), 20000, "test-only")'
      : 'isolated(cwd, ["-e", code])'
  };
  console.log(result.stdout.trim() || JSON.stringify({ error: result.stderr }));
} finally {
  rmSync(cwd, { recursive: true, force: true });
}
`;

test(
  "two registered machines share a project through a restricted key",
  { skip: aliases.length !== 2 },
  async (t) => {
    const client = realpathSync(mkdtempSync(join(tmpdir(), "hf-runners-")));
    const token = "hf-runners-" + randomUUID();
    const config = join(client, "ssh_config");
    const hosts: Host[] = [];
    const runIds: string[] = [];
    const previousState = process.env.XDG_STATE_HOME;
    let store: Store | undefined;
    t.after(() => {
      store?.close();
      if (previousState === undefined) delete process.env.XDG_STATE_HOME;
      else process.env.XDG_STATE_HOME = previousState;
      const errors: unknown[] = [];
      for (const host of hosts)
        try {
          host.admin(
            `set -eu; cd "$HOME/.ssh"
grep -vF ${token} authorized_keys > ${host.dir}/keys.after || true
{ cat ${host.dir}/keys.before; test -z "$(tail -c 1 ${host.dir}/keys.before)" || echo; } > ${host.dir}/keys.expected
if cmp -s ${host.dir}/keys.after ${host.dir}/keys.expected; then cat ${host.dir}/keys.before > authorized_keys
else cat ${host.dir}/keys.after > authorized_keys; fi
! grep -qF ${token} authorized_keys`,
          );
          host.admin(
            `${path}; set -eu; cd ${host.dir}
node --input-type=module <<'CLEANUP'
import {execFileSync} from "node:child_process";
const hc=(...args)=>JSON.parse(execFileSync("hc",args,{encoding:"utf8"}));
for(const run of ${JSON.stringify(runIds)})
 for(const row of hc("ls","--all","--json","--label","factory.run="+run).terminals){
  const terminal=hc("get","--json",row.address);
  if(!terminal.cwd.startsWith("${host.dir}/store/stage-"))throw Error("Unexpected terminal");
  if(terminal.state!=="finished")throw Error("Retaining a live test checkout");
  hc("rm","--json",row.address);
 }
CLEANUP
cd /; rm -rf -- ${host.dir}`,
          );
        } catch (error) {
          errors.push(error);
        }
      rmSync(client, { recursive: true, force: true });
      assert.deepEqual(errors, []);
    });

    const project = join(client, "project");
    seed(project, { factory: true });
    writeFileSync(
      join(project, "slow.test.mjs"),
      'import test from "node:test";\ntest("leave time to disconnect",()=>new Promise(done=>setTimeout(done,6000)));\n',
    );
    git(project, "add", "slow.test.mjs");
    git(project, "commit", "-qm", "Slow check");
    const base = git(project, "rev-parse", "HEAD");
    const bundle = join(client, "project.bundle");
    git(project, "bundle", "create", "-q", bundle, "main");
    const archive = execFileSync(
      "/usr/bin/tar",
      [
        "-czf",
        "-",
        "--no-xattrs",
        "src",
        "examples/reminders",
        "schemas",
        "package.json",
        "vendor/open-factory",
        ...[
          "ajv",
          "yaml",
          "json-schema-traverse",
          "fast-deep-equal",
          "fast-uri",
          "require-from-string",
        ].map((name) => "node_modules/" + name),
      ],
      {
        env: { ...process.env, COPYFILE_DISABLE: "1" },
        maxBuffer: 8 * 1024 * 1024,
      },
    );
    const key = join(client, "key");
    execFileSync("/usr/bin/ssh-keygen", [
      "-q",
      "-t",
      "ed25519",
      "-N",
      "",
      "-C",
      token,
      "-f",
      key,
    ]);
    const publicKey = readFileSync(key + ".pub", "utf8").trim();
    const entries: string[] = [];
    for (const [index, alias] of aliases.entries()) {
      assert.match(alias, /^[a-zA-Z0-9][a-zA-Z0-9_.-]*$/);
      const admin: Host["admin"] = (cmd, input) =>
        execFileSync(
          "/usr/bin/ssh",
          ["-T", "-F", userConfig, ...flags, "--", alias, cmd],
          {
            encoding: "utf8",
            input,
            timeout: 60000,
            stdio: ["pipe", "pipe", "pipe"],
          },
        ).trim();
      const platform = admin("uname -s");
      const dir = admin(
        "umask 077; mktemp -d " +
          (platform === "Darwin" ? "/private/tmp" : "/tmp") +
          "/hf-runners-XXXXXXXX",
      );
      assert.match(dir, /^(?:\/private)?\/tmp\/hf-runners-[A-Za-z0-9]{8}$/);
      admin(
        `set -eu; umask 077; mkdir -p "$HOME/.ssh"; touch "$HOME/.ssh/authorized_keys"; cat "$HOME/.ssh/authorized_keys" > ${dir}/keys.before`,
      );
      const host: Host = {
        alias,
        bridge: "hf-bridge-" + index,
        platform,
        dir,
        checkout: dir + "/" + (index ? "second-path" : "first-path"),
        herdrId: randomUUID().replaceAll("-", ""),
        projectId: "",
        identity: "",
        admin,
      };
      hosts.push(host);
      admin(`umask 077; tar -xzf - -C ${dir}`, archive);
      admin(
        `umask 077; base64 -d > ${dir}/project.bundle`,
        readFileSync(bundle).toString("base64"),
      );
      admin(
        `umask 077; cat > ${dir}/sheep-factory-bridge; chmod 700 ${dir}/sheep-factory-bridge`,
        `#!/bin/sh
set -eu
${path}
export SHEEP_FACTORY_HOME=${dir}/store
cd ${dir}
if test -f disconnect; then exit 255; fi
exec node ${dir}/src/cli.ts remote serve-machine
`,
      );
      const cli = `node ${dir}/src/cli.ts`;
      const granted = JSON.parse(
        admin(
          `${path}; set -eu; umask 077; export SHEEP_FACTORY_HOME=${dir}/store
/usr/bin/git clone -q -b main ${dir}/project.bundle ${host.checkout}
cd ${host.checkout}
${cli} factory import .factory --bind >/dev/null
${cli} remote grant manage`,
        ),
      );
      host.projectId = granted.projectId;
      host.identity = granted.identity;
      admin(
        `set -eu; cd "$HOME/.ssh"; test -z "$(tail -c 1 authorized_keys)" || echo >> authorized_keys; cat >> authorized_keys`,
        `restrict,command="${dir}/sheep-factory-bridge" ${publicKey}\n`,
      );
      const resolved = new Map(
        execFileSync("/usr/bin/ssh", ["-F", userConfig, "-G", alias], {
          encoding: "utf8",
        })
          .split("\n")
          .map((line) => {
            const at = line.indexOf(" ");
            return [line.slice(0, at), line.slice(at + 1)] as const;
          }),
      );
      entries.push(
        [
          "Host " + host.bridge,
          ...[
            "hostname",
            "user",
            "port",
            "userknownhostsfile",
            "hostkeyalias",
            "proxycommand",
            "proxyjump",
          ].flatMap((name) =>
            resolved.has(name) ? [`  ${name} ${resolved.get(name)}`] : [],
          ),
          `  IdentityFile ${key}`,
          "  IdentitiesOnly yes",
          "  IdentityAgent none",
        ].join("\n"),
      );
    }
    writeFileSync(config, entries.join("\n") + "\n");
    assert.notEqual(hosts[0]!.checkout, hosts[1]!.checkout);
    t.diagnostic(hosts.map((h) => h.platform).join(" and ") + " runners ready");

    process.env.XDG_STATE_HOME = client;
    mkdirSync(join(client, "herdr", "client"), { recursive: true });
    const inventory = (
      change: (host: Host, index: number) => object = () => ({}),
    ) =>
      writeFileSync(
        join(client, "herdr", "client", "endpoints.json"),
        JSON.stringify({
          version: 1,
          ssh: hosts.map((host, index) => ({
            id: host.herdrId,
            label: "Runner " + index,
            target: "administration-" + index,
            session: "default",
            enabled: true,
            ...change(host, index),
          })),
        }),
      );
    inventory();
    assert.equal(herdrMachines().length, 2);

    const core = herdrCore();
    const open = () => new Store(join(client, "store"), Date.now, project);
    store = open();
    const factory = resolveFactory(join(project, ".factory"));
    importFactory(store, factory, true);
    const starts: string[] = [];
    let dropStart = false;
    let dropDecision = false;
    const send: Transport = (target, message) => {
      const reply = ssh(target, message, undefined, config);
      if (message.action === "start") {
        starts.push(target);
        if (dropStart) {
          dropStart = false;
          return null;
        }
      }
      if (message.action === "decide" && dropDecision) {
        dropDecision = false;
        return null;
      }
      return reply;
    };
    const envelope = () => ({
      version: 1,
      requestId: randomUUID(),
      projectId: store!.projectId,
    });
    const configure = (host: Host, name: string) =>
      configureRunner(
        store!,
        core,
        {
          ...envelope(),
          command: "configureRunner",
          machine: host.herdrId,
          name,
          bridge: host.bridge,
          checkout: host.checkout,
          destinationProject: host.projectId,
          identity: host.identity,
        },
        send,
      );
    const nameOf = (host: Host) => "runner-" + hosts.indexOf(host);
    for (const host of hosts) configure(host, nameOf(host));
    const start = (choice: string | null, change: object = {}) => {
      const runId = randomUUID();
      runIds.push(runId);
      return queueRunner(
        store!,
        core,
        {
          ...envelope(),
          command: "remoteStart",
          runId,
          choice,
          expectedVersion: 0,
          adapter: "demo",
          taskType: "Bug fix",
          base,
          revision: factory.revision,
          task: demoTask,
          ...change,
        },
        send,
      ) as ReturnType<typeof runnerQueue>[number] & { issue?: string };
    };
    const cancel = (requestId: string) =>
      cancelQueuedRunner(store!, {
        ...envelope(),
        queuedRequestId: requestId,
      });

    await t.test("the dedicated key reaches only the bridge", () => {
      for (const host of hosts) {
        const run = (...args: string[]) =>
          spawnSync("/usr/bin/ssh", ["-F", config, ...flags, ...args], {
            encoding: "utf8",
            input: "",
            timeout: 15000,
          });
        const command = run("-T", host.bridge, "echo reached-a-shell; id");
        assert.notEqual(command.status, 0);
        assert.doesNotMatch(command.stdout, /reached-a-shell|uid=/);
        const forward = run("-W", "127.0.0.1:22", host.bridge);
        assert.notEqual(forward.status, 0);
        assert.doesNotMatch(forward.stdout, /SSH-2\.0/);
        const terminal = run("-tt", host.bridge);
        assert.match(terminal.stderr, /PTY allocation request failed/);
      }
    });

    await t.test("workers cannot reach private host resources", () => {
      for (const host of hosts) {
        const socket = host.admin(
          `find "$HOME" /run/user /tmp /private/tmp -maxdepth 7 -type s \\( -path "*herdr*" -o -path "*hc*" \\) 2>/dev/null | head -1 || true`,
        );
        assert.ok(socket, "Core socket not found on " + host.alias);
        const attempt = (model: boolean) =>
          JSON.parse(
            host.admin(
              `${path}; cd ${host.dir}; node --input-type=module`,
              probeWorker(host.dir, socket, model),
            ),
          );
        const offline = attempt(false);
        assert.deepEqual(
          new Set(Object.values(offline)),
          new Set(["blocked"]),
          JSON.stringify(offline),
        );
        assert.equal(Object.keys(offline).length, 9);
        if (host.platform !== "Darwin") continue;
        const { https, ...rest } = attempt(true);
        assert.equal(https, "allowed");
        assert.deepEqual(
          new Set(Object.values(rest)),
          new Set(["blocked"]),
          JSON.stringify(rest),
        );
      }
    });

    await t.test(
      "a rename keeps the mapping, a new identity needs setup",
      () => {
        const offline = () => refreshRunners(store!, core, send).offline;
        inventory((_host, index) => ({ label: "Renamed " + index }));
        assert.deepEqual(offline(), []);
        const [first] = hosts as [Host, Host];
        first.herdrId = randomUUID().replaceAll("-", "");
        inventory();
        assert.deepEqual(offline(), [nameOf(first)]);
        const blocked = start(nameOf(first));
        assert.equal(blocked.assignment, null);
        cancel(blocked.requestId);
        configure(first, nameOf(first));
        assert.deepEqual(offline(), []);
        inventory((_host, index) => (index ? {} : { enabled: false }));
        const disabled = start(nameOf(first));
        assert.equal(disabled.assignment, null);
        cancel(disabled.requestId);
        inventory();
        assert.deepEqual(starts, []);
      },
    );

    await t.test(
      "a different commit, factory or unsupported adapter is never placed",
      () => {
        git(project, "commit", "--allow-empty", "-qm", "Unprepared");
        const moved = start(null, { base: git(project, "rev-parse", "HEAD") });
        assert.equal(moved.assignment, null);
        assert.match(moved.issue!, /pinned commit/);
        cancel(moved.requestId);
        git(project, "reset", "-q", "--hard", base);

        const skill = join(project, ".factory/skills/retry/SKILL.md");
        const original = readFileSync(skill, "utf8");
        writeFileSync(skill, original + "\nPrefer the smallest change.\n");
        const changed = resolveFactory(join(project, ".factory"));
        assert.notEqual(changed.revision, factory.revision);
        const controller = store!;
        store = new Store(join(client, "changed"), Date.now, project);
        try {
          importFactory(store, changed, true);
          for (const host of hosts) configure(host, nameOf(host));
          const newer = start(null, { revision: changed.revision });
          assert.equal(newer.assignment, null);
          assert.match(newer.issue!, /factory/);
          cancel(newer.requestId);
        } finally {
          store.close();
          store = controller;
          writeFileSync(skill, original);
        }

        for (const host of hosts.filter((h) => h.platform === "Linux")) {
          const model = start(nameOf(host), { adapter: "codex" });
          assert.equal(model.assignment, null);
          cancel(model.requestId);
        }
        assert.deepEqual(starts, []);
      },
    );

    dropStart = true;
    const first = start(null);
    assert.ok(first.assignment);
    assert.equal(first.receipt, null);
    const owner = hosts.find((h) => nameOf(h) === first.assignment!.name)!;
    const other = hosts.find((h) => h !== owner)!;

    await t.test("placement respects choice and capacity", () => {
      const chosen = start(nameOf(owner));
      assert.equal(chosen.assignment, null);
      assert.match(chosen.issue!, /capacity/);
      cancel(chosen.requestId);
      const second = start(null);
      assert.equal(second.assignment?.name, nameOf(other));
      assert.ok(second.receipt);
      const third = start(null);
      assert.equal(third.assignment, null);
      assert.match(third.issue!, /capacity/);
      cancel(third.requestId);
    });

    const counts = (host: Host) =>
      JSON.parse(
        host.admin(
          `${path}; cd ${host.checkout}; SHEEP_FACTORY_HOME=${host.dir}/store node --input-type=module`,
          `import {Store} from "${host.dir}/src/storage/store.ts";
import {history} from "${host.dir}/src/delivery/records.ts";
const store=new Store(process.env.SHEEP_FACTORY_HOME);
const runs=store.db.prepare("SELECT run_id,state FROM deliveries").all();
console.log(JSON.stringify(runs.map(r=>({...r,events:history(store,r.run_id).map(e=>e.event)}))));
store.close();`,
        ),
      ) as { run_id: string; state: string; events: string[] }[];

    await t.test(
      "closing the client leaves one delivery per host",
      async () => {
        store!.close();
        await delay(3000);
        store = open();
        const { queue } = refreshRunners(store, core, send);
        const placed = queue.filter(
          (item) => item.receipt?.state !== "canceled",
        );
        assert.equal(placed.length, 2);
        assert.ok(placed.every((item) => item.receipt));
        assert.equal(
          placed.find((item) => item.runId === first.runId)?.assignment?.name,
          nameOf(owner),
        );
        assert.equal(starts.filter((s) => s === owner.bridge).length, 2);
        assert.equal(starts.filter((s) => s === other.bridge).length, 1);
        for (const host of hosts) assert.equal(counts(host).length, 1);
      },
    );

    await t.test("review, rework and accept on each host", async () => {
      for (const host of hosts) {
        const { runId } = runnerQueue(store!).find(
          (item) =>
            item.assignment?.name === nameOf(host) &&
            item.receipt?.state !== "canceled",
        )!;
        const act = (
          action: string,
          data: object = {},
          requestId = randomUUID(),
        ) =>
          runnerAction(
            store!,
            core,
            {
              ...envelope(),
              requestId,
              name: nameOf(host),
              destinationProject: host.projectId,
              identity: host.identity,
              action,
              data: { runId, ...data },
            },
            send,
          );
        const review = async (attempt: number) => {
          const deadline = Date.now() + 90000;
          while (Date.now() < deadline) {
            const run = act("detail");
            if (run.state === "await_owner" && run.attempt === attempt)
              return run;
            assert.equal(run.state, "running");
            await delay(500);
          }
          throw Error("No review gate on " + host.alias);
        };
        const decision = (
          run: Awaited<ReturnType<typeof review>>,
          disposition: string,
          reason = "",
        ) => ({
          expectedVersion: run.version,
          ...run.gate,
          disposition,
          reason,
        });
        const original = await review(1);
        assert.equal(original.regression.exit, 1);
        assert.equal(original.check.exit, 0);

        host.admin(`touch ${host.dir}/disconnect`);
        const stale = remote(store!, core, ["status", nameOf(host)], send);
        assert.equal(stale.stale, true);
        assert.deepEqual(stale.capabilities, []);
        assert.throws(
          () => act("decide", decision(original, "accept")),
          /Unknown delivery or decision/,
        );
        host.admin(`rm ${host.dir}/disconnect`);
        assert.equal(act("detail").version, original.version);

        act("decide", decision(original, "rework", "Cover offline replay"));
        const revised = await review(2);
        assert.match(revised.diff, /offline replay/);
        assert.throws(() => act("decide", decision(original, "accept")));
        assert.equal(act("detail").state, "await_owner");
        const approval = randomUUID();
        dropDecision = true;
        assert.throws(
          () => act("decide", decision(revised, "accept"), approval),
          /Unknown delivery or decision/,
        );
        assert.equal(
          act("decide", decision(revised, "accept"), approval).state,
          "accepted",
        );
        const checkout = host.admin(
          `cd ${host.checkout}; /usr/bin/git rev-parse HEAD; /usr/bin/git branch --list 'herdr/*' --format '%(refname:short)'; /usr/bin/git status --short`,
        );
        assert.equal(checkout, base + "\nherdr/" + runId);
        const [record, ...extra] = counts(host);
        assert.deepEqual(extra, []);
        assert.equal(record!.state, "accepted");
        assert.equal(
          record!.events.filter((event) => event === "owner_accept").length,
          1,
        );
      }
      assert.equal(git(project, "branch", "--list", "herdr/*"), "");
    });

    await t.test("a late reply cannot fill a replaced enrollment", () => {
      const [host] = hosts as [Host, Host];
      const name = nameOf(host);
      const old = host.identity;
      const late: Transport = (target, message) => {
        const reply = send(target, message);
        remote(store!, core, ["remove", name]);
        host.identity = JSON.parse(
          host.admin(
            `${path}; cd ${host.checkout}; SHEEP_FACTORY_HOME=${host.dir}/store node ${host.dir}/src/cli.ts remote grant read`,
          ),
        ).identity;
        remote(
          store!,
          core,
          ["enroll", name, host.bridge, host.projectId, host.identity],
          send,
        );
        return reply;
      };
      remote(store!, core, ["status", name], late);
      const saved = destinations(store!).find((entry) => entry.name === name)!;
      assert.notEqual(host.identity, old);
      assert.equal(saved.snapshot.identity, host.identity);
      assert.deepEqual(saved.snapshot.capabilities, ["status"]);
    });

    await t.test("revoked grants and keys fail on the next request", () => {
      for (const host of hosts) {
        const status = () =>
          remote(store!, core, ["status", nameOf(host)], send);
        assert.equal(status().stale, false);
        host.admin(
          `${path}; cd ${host.checkout}; SHEEP_FACTORY_HOME=${host.dir}/store node ${host.dir}/src/cli.ts remote grant off`,
        );
        assert.throws(status, /Invalid bridge identity/);
        host.admin(
          `set -eu; cd "$HOME/.ssh"; grep -vF ${token} authorized_keys > ${host.dir}/keys.revoked || true; cat ${host.dir}/keys.revoked > authorized_keys`,
        );
        const denied = spawnSync(
          "/usr/bin/ssh",
          ["-T", "-F", config, ...flags, host.bridge],
          { encoding: "utf8", input: "", timeout: 15000 },
        );
        assert.equal(denied.status, 255);
        assert.match(denied.stderr, /Permission denied/);
      }
    });
  },
);
