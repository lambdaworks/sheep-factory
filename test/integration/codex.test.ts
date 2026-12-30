import { isolateAccounts } from "../support/checkout.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { join, dirname } from "node:path";
import { tmpdir } from "node:os";
import {
  findCodex,
  locations,
  requireCodex,
} from "../../src/delivery/codex.ts";
import { localCore } from "../support/core.ts";
import { Store } from "../../src/storage/store.ts";
import { panelCommand } from "../../src/panel/bridge.ts";
import { seed, demoTask } from "../../src/delivery/demo.ts";
import { create } from "../../src/delivery/engine.ts";
import { importFactory } from "../../src/factory/revisions.ts";
import { resolveFactory } from "../../src/factory/resolve.ts";
import { branchFixture } from "../support/blueprint.ts";
import { hash } from "../../src/digest.ts";
import { writeObject } from "../../src/storage/artifacts.ts";
import { samplePng } from "../support/screenshot.ts";

test("Desktop finds standalone Codex with no override or shell PATH and respects an explicit selection", (t) => {
  const base = realpathSync(mkdtempSync(join(tmpdir(), "hf-adapter-")));
  t.after(() => rmSync(base, { recursive: true, force: true }));
  const defaults = locations(base).slice(0, 2);
  const bin = defaults[0]!,
    standalone = defaults[1]!;
  const project = join(base, "repo"),
    store = join(base, "store");
  for (const p of [bin, standalone]) mkdirSync(dirname(p), { recursive: true });
  writeFileSync(standalone, "fixture", { mode: 0o700 });
  symlinkSync(standalone, bin);
  assert.equal(findCodex(store, project, "", defaults), standalone);
  assert.equal(
    findCodex(store, project, process.execPath, defaults),
    realpathSync(process.execPath),
  );
  assert.equal(findCodex(store, project, "./codex", defaults), undefined);
  assert.equal(
    findCodex(store, project, join(base, "missing"), defaults),
    undefined,
  );
  chmodSync(standalone, 0o600);
  assert.equal(findCodex(store, project, "", defaults), undefined);
  for (const dir of [project, store]) {
    mkdirSync(dir);
    const binary = join(dir, "codex");
    writeFileSync(binary, "fixture", { mode: 0o700 });
    const link = join(base, dir === store ? "state-link" : "repo-link");
    symlinkSync(binary, link);
    assert.equal(findCodex(store, project, link, defaults), undefined);
  }
});

test("Codex installed by npm under nvm or fnm resolves to its native binary", (t) => {
  const base = realpathSync(mkdtempSync(join(tmpdir(), "hf-npm-")));
  t.after(() => rmSync(base, { recursive: true, force: true }));
  const arch = process.arch === "arm64" ? "aarch64" : "x86_64";
  const target =
    arch +
    (process.platform === "darwin" ? "-apple-darwin" : "-unknown-linux-musl");
  const add = (prefix: string, complete = true) => {
    const root = join(prefix, "lib/node_modules/@openai/codex");
    const wrapper = join(root, "bin/codex.js");
    const native = join(
      root,
      "node_modules/@openai",
      "codex-" + process.platform + "-" + process.arch,
      "vendor",
      target,
      "bin/codex",
    );
    for (const file of complete ? [wrapper, native] : [wrapper]) {
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, "fixture", { mode: 0o700 });
    }
    mkdirSync(join(prefix, "bin"));
    symlinkSync(wrapper, join(prefix, "bin/codex"));
    return native;
  };
  const find = () =>
    findCodex(
      join(base, "store"),
      join(base, "repo"),
      "",
      locations(base).filter((path) => path.startsWith(base)),
    );
  assert.equal(find(), undefined);
  const fnm = join(base, ".local/share/fnm/node-versions");
  const nvm = join(base, ".nvm/versions/node");
  const last = add(join(fnm, "v24.12.0/installation"));
  assert.equal(find(), last);
  add(join(nvm, "v9.0.0"));
  const newer = add(join(nvm, "v22.21.1"));
  assert.equal(find(), newer);
  add(join(nvm, "v24.19.0"), false);
  assert.equal(find(), newer);
});

test("missing Core credential is distinct from an absent executable and cannot queue work", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "hf-credential-"));
  const cwd = process.cwd(),
    override = process.env.SHEEP_FACTORY_CODEX;
  isolateAccounts(t, dir);
  const home = join(dir, "state");
  const project = join(dir, "project");
  seed(project);
  process.chdir(project);
  const store = new Store(home);
  t.after(() => {
    store.close();
    process.chdir(cwd);
    rmSync(dir, { recursive: true, force: true });
    if (override === undefined) delete process.env.SHEEP_FACTORY_CODEX;
    else process.env.SHEEP_FACTORY_CODEX = override;
  });
  const { core } = localCore();
  process.env.SHEEP_FACTORY_CODEX = process.execPath;
  assert.equal(panelCommand(home, core, "snapshot").result.codex, true);
  core.codexCredential = () => "missing";
  assert.throws(() => requireCodex(store, core), /CODEX_API_KEY/);
  core.codexCredential = () => "configured";
  assert.deepEqual(requireCodex(store, core), {
    binary: realpathSync(process.execPath),
    auth: "api-key",
  });
  process.env.SHEEP_FACTORY_CODEX = join(dir, "missing");
  assert.equal(panelCommand(home, core, "snapshot").result.codex, false);
  assert.throws(() => requireCodex(store, core), /SHEEP_FACTORY_CODEX/);
  assert.equal(
    store.db.prepare("SELECT count(*) AS n FROM deliveries").get()?.n,
    0,
  );
});

test("Codex selects an exact isolated session and verifies the returned thread ID", {
  skip: process.platform !== "darwin",
}, async (t) => {
  const { execFileSync } = await import("node:child_process");
  const { codexJson } = await import("../../src/delivery/codex-json.ts");
  const { sessionSupport } = await import("../../src/delivery/isolation.ts");
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "hf-session-")));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const binary = join(dir, "codex");
  const key = "1472e87e-4fb7-4c9e-a496-158597ca6632";
  const thread = "afa6d03c-404e-4918-857a-32fe2ab384cc";
  execFileSync("/usr/bin/cc", ["-x", "c", "-", "-o", binary], {
    input: `
 #include <stdio.h>
 #include <stdlib.h>
 #include <string.h>
 int main(int argc,char **argv){
   if(!strcmp(argv[argc-1],"--version")){puts("codex-cli 1");return 0;}
   if(!strcmp(argv[argc-1],"--help")){puts("SESSION_ID --json --output-schema");return 0;}
   int json=0;
   for(int i=1;i<argc;i++){
     if(!strcmp(argv[i],"--ephemeral")||!strcmp(argv[i],"--last"))return 1;
     if(!strcmp(argv[i],"--json"))json=1;
   }
   if(!json)return 2;
   char path[4096];snprintf(path,sizeof(path),"%s/history",getenv("CODEX_HOME"));
   if(argc<6||strcmp(argv[argc-3],"--image"))return 6;
   FILE *png=fopen(argv[argc-2],"rb");if(!png||fgetc(png)!=137)return 7;fclose(png);
   int resume=!strcmp(argv[argc-5],"resume");
   if(resume&&(!fopen(path,"r")||strcmp(argv[argc-4],"${thread}")))return 3;
   if(!resume&&fopen(path,"r"))return 4;
   FILE *f=fopen(path,"w");if(!f)return 5;fclose(f);
   FILE *out=fopen("answer.json","w");fputs(resume?"2":"1",out);fclose(out);
   puts(getchar()=='!'?"{\\"type\\":\\"thread.started\\",\\"thread_id\\":\\"${key}\\"}":"{\\"type\\":\\"thread.started\\",\\"thread_id\\":\\"${thread}\\"}");
   return 0;
 }`,
  });
  assert.equal(sessionSupport(binary), true);
  assert.equal(sessionSupport(process.execPath), false);
  // An older executable may run ephemeral calls but lack session support.
  const legacy = join(dir, "old-cli");
  execFileSync("/usr/bin/cc", ["-x", "c", "-", "-o", legacy], {
    input: '#include <stdio.h>\nint main(void){puts("codex-cli 0");return 0;}',
  });
  const project = join(dir, "project");
  seed(project, { factory: true });
  const { factory } = branchFixture(project);
  const store = new Store(join(dir, "state"), Date.now, project);
  t.after(() => store.close());
  importFactory(store, resolveFactory(factory), true);
  assert.throws(
    () =>
      create(store, "unavailable", demoTask, {
        binary: legacy,
        auth: "api-key",
      }),
    /cannot confirm and resume/,
  );
  assert.equal(
    store.db.prepare("SELECT count(*) AS n FROM deliveries").get()?.n,
    0,
  );
  const previous = process.env.CODEX_API_KEY;
  process.env.CODEX_API_KEY = "fixture";
  t.after(() => {
    if (previous === undefined) delete process.env.CODEX_API_KEY;
    else process.env.CODEX_API_KEY = previous;
  });
  let actual = "";
  const png = Buffer.from(samplePng, "base64");
  const digest = hash(png);
  writeObject(dir, png, digest);
  const turn = (prompt: string, id?: string) =>
    codexJson(
      {
        binary,
        model: "",
        reasoning: null,
        seconds: 5,
        auth: "api-key",
        session: { key, id },
        images: [digest],
      },
      dir,
      {},
      prompt,
      (value) => (actual = value),
    );
  assert.equal(turn("scope"), 1);
  assert.equal(actual, thread);
  assert.equal(turn("plan", actual), 2);
  assert.throws(() => turn("!", actual), /expected session/);
});
