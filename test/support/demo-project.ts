import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { seed } from "../../src/delivery/demo.ts";
import { create } from "../../src/delivery/engine.ts";
import { importFactory } from "../../src/factory/revisions.ts";
import { resolveFactory } from "../../src/factory/resolve.ts";
import { Store } from "../../src/storage/store.ts";

export function demoProject(home: string, directory: string) {
  const root = resolve(directory);
  const metadata = seed(root, { factory: true });
  const store = new Store(home, Date.now, root);
  try {
    const input = resolveFactory(join(root, ".factory"));
    return { ...metadata, ...importFactory(store, input, true) };
  } finally {
    store.close();
  }
}

export function demoRun(home: string, project: string, runId: string) {
  const store = new Store(home, Date.now, project);
  try {
    create(store, runId);
  } finally {
    store.close();
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const home = process.env.SHEEP_FACTORY_HOME;
  const [, , project, ...rest] = process.argv;
  if (!home || !project || rest.length)
    throw Error("Use SHEEP_FACTORY_HOME=DIR demo-project.ts PROJECT");
  console.log(JSON.stringify(demoProject(home, project)));
}
