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
import { seed } from "../../src/delivery/demo.ts";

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

test("missing Core credential is distinct from an absent executable and cannot queue work", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "hf-credential-"));
  const cwd = process.cwd(),
    override = process.env.SHEEP_FACTORY_CODEX;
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
