import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
  mkdirSync,
  readFileSync,
  writeFileSync,
  readdirSync,
  unlinkSync,
  symlinkSync,
} from "node:fs";
import { fileURLToPath } from "node:url";
import { join, dirname } from "node:path";
import { workspace } from "../support/checkout.ts";
import { localCore } from "../support/core.ts";
import { seed, demoTask, demoEdits } from "../../src/delivery/demo.ts";
import { git } from "../../src/delivery/git.ts";
import { importFactory } from "../../src/factory/revisions.ts";
import { resolveFactory } from "../../src/factory/resolve.ts";
import { create, drive } from "../../src/delivery/engine.ts";
import { availableHarnesses, checkPin } from "../../src/delivery/harnesses.ts";
import { detail } from "../../src/panel/snapshot.ts";
import { parseResponse } from "../../src/delivery/structured.ts";

test("mixed subscription workers execute in isolation, keep credentials private and stop on changed access", (t) => {
  const { root, open } = workspace(t);
  const project = join(root, "project");
  seed(project, { factory: true });
  const dir = join(project, ".factory");
  function edit(file: string, before: string, after: string) {
    const path = join(dir, file);
    writeFileSync(path, readFileSync(path, "utf8").replace(before, after));
  }
  edit(
    "factory.yaml",
    "type: codex\n    model: gpt-6.2-sol",
    "type: claude-code\n    model: claude-sonnet-4-6",
  );
  edit(
    "workers/builder/worker.md",
    "workerRole: implement",
    "workerRole: implement\nharness: {type: pi, model: gpt-5.4}",
  );
  edit(
    "workers/reviewer/worker.md",
    "  reasoningLevel: high",
    "  type: opencode\n  model: gpt-5.4",
  );
  git(project, "commit", "-qam", "Select worker harnesses");
  const store = open(project);
  const { core } = localCore({
    ...process.env,
    OPENAI_API_KEY: "forbidden",
    CODEX_API_KEY: "forbidden",
    ANTHROPIC_API_KEY: "forbidden",
  });
  importFactory(store, resolveFactory(dir), true);
  const pi = join(process.env.PI_CODING_AGENT_DIR!, "auth.json");
  const claude = join(process.env.CLAUDE_CONFIG_DIR!, ".credentials.json");
  const opencode = join(process.env.XDG_DATA_HOME!, "opencode/auth.json");
  const binary = join(root, "fixture");
  const end = { to: "end", reason: "Done" };
  const payload = {
    behavior: demoTask.acceptance,
    reproduction: demoTask.task,
    files: demoEdits(1).map((edit) => edit.path),
    routes: {
      accept: end,
      discard: end,
      rework: { to: "implement", reason: "Feedback" },
    },
  };
  const answer = (...events: unknown[]) =>
    JSON.stringify(events.map((e) => JSON.stringify(e)).join("\n"));

  const sid = "2d7cccd1-8d0a-4010-bd91-84f53ac6b0ae";
  const sessionID = "ses_test12345678";
  execFileSync("/usr/bin/cc", ["-x", "c", "-", "-o", binary], {
    input: `
 #include <sys/stat.h>
 #include <stdio.h>
 #include <stdlib.h>
 #include <string.h>
 int main(int argc,char **argv){
 if(argc<2)return 1;
 if(!strcmp(argv[1],"--version")){puts("1.2.3");return 0;}
 if(getenv("OPENAI_API_KEY")||getenv("CODEX_API_KEY")||getenv("ANTHROPIC_API_KEY")||getenv("CLAUDE_CODE_OAUTH_TOKEN"))return 2;
 int cl=!!fopen(".claude/.credentials.json","r"), pi=!!fopen(".pi/agent/auth.json","r"), oc=!!fopen(".local/share/opencode/auth.json","r");
 if(cl+pi+oc!=1 || fopen("${pi}.sibling","r")||fopen("${pi}","a"))return 7;
 if(!strcmp(argv[1],"auth")){
 if(cl)puts(${answer({ loggedIn: true, authMethod: "claude.ai" })});
 if(pi)puts(${answer({ status: "ready", provider: "openai", authType: "oauth" })});
 if(oc)puts("●  OpenAI  oauth");
 return 0;}
 char prompt[65536]={0};
 fread(prompt,1,sizeof(prompt)-1,stdin);
 if(!strstr(prompt,"reminders.mjs"))return 3;
 if(!strcmp(argv[1],"--safe-mode")&&cl){
 puts(${answer({ subtype: "success", is_error: false, session_id: sid, structured_output: payload })});return 0;}
 if(!strcmp(argv[1],"--mode")&&pi){
 puts(${answer({ type: "session", id: sid }, { type: "message_end", message: { role: "assistant", stopReason: "stop", content: [{ type: "text", text: JSON.stringify({ summary: "Fix retries", edits: demoEdits(1) }) }] } }, { type: "agent_settled", aborted: false })});return 0;}
 if(!strcmp(argv[1],"run")&&oc){
 puts(${answer({ type: "text", sessionID, part: { text: JSON.stringify({ summary: "Looks good", findings: [] }) } }, { type: "step_finish", sessionID, part: { reason: "stop" } })});return 0;}
 return 4;
 }`,
  });
  for (const name of ["CLAUDE", "PI", "OPENCODE", "CODEX"]) {
    const key = "SHEEP_FACTORY_" + name;
    const prior = process.env[key];
    process.env[key] = name === "CODEX" ? join(root, "missing") : binary;
    t.after(() => {
      if (prior === undefined) delete process.env[key];
      else process.env[key] = prior;
    });
  }
  assert.throws(
    () => create(store, "missing", demoTask, core),
    /Sign in to Claude/,
  );
  for (const file of [pi, claude, opencode]) {
    mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
    writeFileSync(file, "private-test-access", { mode: 0o600 });
  }
  writeFileSync(pi + ".sibling", "private");
  const cli = fileURLToPath(new URL("../../src/cli.ts", import.meta.url));
  const command = (...args: string[]) =>
    JSON.parse(
      execFileSync(process.execPath, [cli, "delivery", ...args], {
        encoding: "utf8",
        env: { ...process.env, SHEEP_FACTORY_HOME: store.root },
      }),
    );
  assert.deepEqual(command("login", "pi"), { command: "pi auth login openai" });
  assert.equal(command("harnesses").harnesses.pi.status, "Ready");
  const access = availableHarnesses(store, core);
  assert.equal(access.codex!.status, "Not installed");
  assert.equal(access.pi!.status, "Ready");
  create(store, "mixed", demoTask, core);
  const run = drive(store, core, "mixed");
  assert.equal(run.state, "await_owner", run.reason);
  assert.equal(run.check?.exit, 0);
  const view = detail(store, "mixed");
  assert.deepEqual(
    Object.values(view.pins!).map((w) => w.type),
    ["claude-code", "pi", "opencode"],
  );
  assert.equal(view.pins!.builder!.auth, "subscription");
  assert.ok(!JSON.stringify(view.pins).includes(binary));
  assert.doesNotMatch(
    JSON.stringify([run, access, view]),
    /sk-ant-oat|private-test-access|private-refresh/,
  );
  assert.equal(
    readdirSync(store.root).some((name) => name.startsWith("login-")),
    false,
  );
  assert.equal(readFileSync(pi, "utf8"), "private-test-access");
  unlinkSync(pi);
  assert.throws(
    () => checkPin(store, core, run.pins!.builder),
    /Sign in to Pi/,
  );
  checkPin(store, core, run.pins!.reviewer);
  assert.equal(availableHarnesses(store, core).pi!.status, "Sign-in required");
  symlinkSync(claude, pi);
  assert.throws(
    () => checkPin(store, core, run.pins!.builder),
    /credential file/,
  );
  process.env.SHEEP_FACTORY_CODEX = binary;
  core.codexCredential = () => "configured";
  mkdirSync(process.env.CODEX_HOME!);
  writeFileSync(join(process.env.CODEX_HOME!, "auth.json"), "invalid");
  assert.equal(
    availableHarnesses(store, core).codex!.status,
    "Sign-in required",
  );
});
test("invalid replies and interrupted streams cannot become evidence", () => {
  assert.throws(() =>
    parseResponse(
      "claude-code",
      '{"subtype":"success","is_error":true,"structured_output":{}}',
    ),
  );
  assert.throws(() =>
    parseResponse("opencode", '{"type":"text","part":{"text":"{}"}}'),
  );
  assert.throws(() =>
    parseResponse("pi", '{"type":"agent_settled","aborted":true}'),
  );
});

test("Pi requires one completed turn in one session", () => {
  const start = { type: "session", id: "a" };
  const message = {
    type: "message_end",
    message: {
      role: "assistant",
      stopReason: "stop",
      content: [{ type: "text", text: "{}" }],
    },
  };
  const end = { type: "agent_settled", aborted: false };
  for (const extra of [start, message, end, { type: "error" }])
    assert.throws(() =>
      parseResponse(
        "pi",
        [start, message, extra, end].map((x) => JSON.stringify(x)).join("\n"),
      ),
    );
});
