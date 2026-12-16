import { setTimeout as delay } from "node:timers/promises";
import { execute } from "../commands.ts";
import { herdrCore } from "./core.ts";
import { CommandError, id } from "../contract.ts";
import { Store } from "../storage/store.ts";

const runId = id(process.argv[2]);
const coordinatorId = id(process.argv[3]);
const store = new Store(process.env.HERDR_FACTORY_HOME!);
const core = herdrCore();

// Bound the lifetime of this fixture observer. A later reconcile can resume
// from its last committed observation without allocating a second worker.
try {
  for (let poll = 0; poll < 10; poll++) {
    if (poll) await delay(Math.min(250 * 2 ** (poll - 1), 2000));
    try {
      const result = execute(store, core, {
        command: "reconcile",
        runId,
        requestId: coordinatorId + "-" + poll,
      });
      if (result.state !== "pending") break;
    } catch (error) {
      if (!(error instanceof CommandError && error.code === "conflict"))
        throw error;
    }
  }
} finally {
  store.close();
}
