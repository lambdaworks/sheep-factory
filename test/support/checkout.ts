import type { TestContext } from "node:test";
import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Store } from "../../src/storage/store.ts";

// Register cleanup before seeding a repository or opening SQLite can fail.
export function isolateAccounts(t: TestContext, root: string) {
  for (const [key, dir] of Object.entries({
    CODEX_HOME: "codex",
    CLAUDE_CONFIG_DIR: "claude",
    PI_CODING_AGENT_DIR: "pi",
    XDG_DATA_HOME: "data",
  })) {
    const old = process.env[key];
    process.env[key] = join(root, dir);
    t.after(() => {
      if (old === undefined) delete process.env[key];
      else process.env[key] = old;
    });
  }
}
export function workspace(t: TestContext) {
  const cwd = process.cwd();
  const root = realpathSync(mkdtempSync(join(tmpdir(), "hf-test-")));
  isolateAccounts(t, root);
  const stores: Store[] = [];
  t.after(() => {
    process.chdir(cwd);
    for (const store of stores) store.close();
    rmSync(root, { recursive: true, force: true });
  });
  function open(checkout: string, now = Date.now) {
    process.chdir(checkout);
    const store = new Store(join(root, "state"), now);
    stores.push(store);
    return store;
  }
  return { root, cwd, open };
}
