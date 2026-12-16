import type { TestContext } from "node:test";
import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Store } from "../../src/storage/store.ts";

// Register cleanup before seeding a repository or opening SQLite can fail.
export function workspace(t: TestContext) {
  const cwd = process.cwd();
  const root = realpathSync(mkdtempSync(join(tmpdir(), "hf-test-")));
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
