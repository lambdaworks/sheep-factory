import { CommandError, id } from "../contract.ts";
import { Store } from "../storage/store.ts";
import { RevisionError } from "../factory/revisions.ts";
import { benchmarkDemo } from "./demo.ts";
import { liveCommand } from "./live.ts";
import { previewBenchmark } from "./plan.ts";
import {
  listBenchmarks,
  runBenchmark,
  showBenchmark,
  cancelBenchmark,
} from "./project.ts";

export async function benchmarkCommand(root: string, args: string[]) {
  const [cmd, key, suite, candidate, base] = args;
  if (cmd === "demo" && key && args.length === 2) return benchmarkDemo(key);
  const store = new Store(root);
  try {
    if (cmd === "live") return await liveCommand(store, args.slice(1));
    if (cmd === "list" && args.length === 1) return listBenchmarks(store);
    if (cmd === "show" && key && args.length === 2)
      return showBenchmark(store, key);
    if (cmd === "cancel" && key && args.length === 2)
      return cancelBenchmark(store, key);
    if (cmd === "run" && key && suite && candidate && args.length <= 5)
      return await runBenchmark(store, key, suite, candidate, base);
    if (cmd === "compare" && key && suite && args.length === 3)
      return await runBenchmark(store, key, id(suite));
    if (cmd === "plan" && key && args.length <= 4)
      return previewBenchmark(store, id(key), suite, candidate);
    throw new CommandError(
      "invalid",
      "Use benchmark demo DIR, plan SUITE [CANDIDATE [BASELINE]], run ID SUITE CANDIDATE [BASELINE], compare ID SUITE, list, show ID, cancel ID or live.",
    );
  } catch (e) {
    if (e instanceof RevisionError)
      throw new CommandError("conflict", e.message);
    throw e;
  } finally {
    store.close();
  }
}
